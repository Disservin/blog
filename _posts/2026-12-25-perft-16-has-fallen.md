---
date: 2026-12-25
title: "Perft 16 Has Fallen"
description: >
  How we counted every 16-ply chess game, and what it took.
tags:
 - chess
 - cuda
 - gpu
 - c++
math: true
---

<link rel="stylesheet" href="{{ '/assets/css/perft-viz.css' | relative_url }}">
<script defer src="{{ '/assets/js/perft-plan.js' | relative_url }}"></script>
<script defer src="{{ '/assets/js/perft-viz.js' | relative_url }}"></script>

On Christmas Day 2026, after about 18 hours on up to 110 rented GPUs, we had the exact number of ways to play the first 16
half-moves of a chess game:

> **perft(16) = 65,073,183,621,178,338,658,272**
{: .prompt-tip }

Until now, the exact count was only known up to 15 half-moves. Ankan Banerjee
[computed perft(15)](https://www.chessprogramming.org/Perft) = 2,015,099,950,053,364,471,960 in August 2017 with the GPU program
[perft_gpu](https://github.com/ankan-ban/perft_gpu), running it twice for several days on a cluster of Nvidia DGX-1 servers.  
For 16 there were just [estimates](https://talkchess.com/viewtopic.php?t=83392) of about $6.5 \cdot 10^{22}$.

Visiting that many games one by one is hopeless. At two trillion games per second, about what
[gpu-perft](https://github.com/Disservin/gpu-perft) reaches on an RTX 4090 when it follows every path, it would take
roughly a thousand years. We did it for about <span class="mathjax_ignore">$330</span>, because the trick is to avoid visiting most of them. This post covers:

- [how gpu-perft works](#the-four-ideas) and where its speed comes from
- [what it does differently](#compared-with-perft_gpu_2026) from [perft_gpu_2026](https://github.com/ankan-ban/perft_gpu_2026), the
  engine its early design was based on
- [the perft 16 run](#the-perft-16-run): how long it took, what it cost and how we checked the result
- [which GPU is best](#gpu-comparison) for this, and [what perft 17 would take](#estimating-perft-17)

We also found two bugs in other programs along the way.  

One makes perft_gpu_2026
[miss an en passant capture](#a-bug-in-perft_gpu_2026).  
The other made an earlier
[estimate of perft 16 too low](#why-the-older-estimate-was-too-low).

## Perft in one minute

*Perft* counts the legal move sequences of a fixed length from a position. One half-move, by either side, is called a
*ply*. From the start position the counts are `20`, `400`, `8,902`, `197,281` and so on. It is the standard test for a move
generator, because almost any bug changes the count.

Perft ignores draws by repetition, by the fifty-move rule and by insufficient material. Only checkmate and stalemate end a
game early.

The textbook version is a short recursion:

```cpp
uint64_t perft(const Board& board, int depth) {
    if (depth == 0) return 1;

    uint64_t nodes = 0;
    for (Move move : legal_moves(board))
        nodes += perft(board.after(move), depth - 1);
    return nodes;
}
```

Two well-known tricks make it much faster:

- **Bulk counting.** With one ply left, return the number of legal moves instead of playing them.
- **A hash table.** Different move orders reach the same position. Store its count and look it up the next time.

gpu-perft uses a variant of both and adds two more ideas for the GPU.

## The four ideas

A GPU is bad at following a single line of play, so gpu-perft [searches a whole ply at once](#1-search-a-whole-ply-at-once).
Many of the positions in a ply are the same, and those are [searched only once](#2-search-equal-positions-only-once). Most of the
remaining work is in the last two plies, where the engine [calculates most of the counts](#3-calculate-the-last-two-plies)
instead of playing the moves. Deep searches do not fit into memory, so they are
[split into parts](#4-split-the-search-without-separating-copies) that keep equal positions together.

## 1. Search a whole ply at once

A CPU core is good at following one line to its end. A GPU has thousands of threads that work best when they all do the
same thing. That suits a breadth-first search, which gpu-perft does one ply after the other:

1. Start with a list of positions in GPU memory. At first it holds only the start position.
2. Generate all legal moves of all positions in the list, in parallel.
3. Write the resulting positions, the *children*, to a new list. Continue with that list.

The difference is easiest to see in a tiny version of chess, which we will use a few more times. White may only play e4, d4 or
Nf3, and Black only e5 or Nc6, each of them once. Every box is the position after that move:

<figure class="pviz" data-viz="tree"></figure>

Each thread takes one position, its *parent*, and writes the children. But where in the new list? Positions have different
numbers of moves, so a thread does not know how much space the others need.

> **What is a warp?** NVIDIA GPUs do not run threads one by one, but in fixed groups of 32 called *warps*. The threads of a
> warp normally execute the same instruction together, each on its own data. If one of them has more to do, the others wait.
{: .prompt-tip }

The 32 threads of a warp solve this together. They add up how many children they have and reserve space for all of them at
once, by increasing a shared counter. Each thread then writes to its own section of the reserved space. With only four
threads, it looks like this:

<figure class="pviz" data-viz="slots"></figure>

### Batches

A complete ply soon becomes too large for memory. The engine therefore cuts a long list into *batches* of up to about four
million positions. It searches one batch all the way down before it starts the next, so only a few lists have to be in
memory at any time.

## 2. Search equal positions only once

Different move orders often lead to the same position. After 1.e4 e5 2.Nf3 and after 1.Nf3 e5 2.e4, the board is
identical, and so is everything that can follow. En passant makes no difference here, because it only counts if an enemy pawn is
ready to capture. Searching the position twice is wasted work.

In a recursive perft, the hash table prevents this. It stores the answer *below* a position, and the second visit just looks
it up. That does not work well here: in a breadth-first search, both copies turn up in the same list, before either of them has
an answer.

What we do know at that point is **how many paths led to each position**. Every position in a list therefore carries a
*path count*. When two entries hold the same position, gpu-perft keeps one of them and adds up their path counts. This is what
we call *merging*. In the tiny game it looks like this:

<figure class="pviz" data-viz="merge"></figure>

From then on, a merged position is searched once but counts as often as it was reached. If two paths lead to a position with 30
replies, it adds 60 to the result. In general, for any ply $k$ of the search:

$$
\text{perft}(d) = \sum_{p\,\in\,\text{distinct positions at ply } k} \text{paths}(p) \cdot \text{perft}(p,\, d-k)
$$

This also means that no result has to travel back up the tree. The last plies simply add to one 128-bit total.

After 11 plies there are 2,097,651,003,696,806 paths, but only
[726,155,461,002 distinct positions](https://oeis.org/A083276). Each position stands for almost 2,900 paths on average,
and the ratio grows with depth.

### How copies are found

The engine finds copies with a hash table in GPU memory. For every new child, a thread

1. calculates a hash of the position, which gives a place in the table,
2. stores the position there with its path count, if the place is free,
3. or compares the two positions, if the place is taken. If they are equal, it adds its path count to the stored one. If not,
   it tries the next place.

The comparison in step 3 always looks at the full position: all pieces, castling rights and en passant. Two different positions
can have the same hash, and treating them as equal would make the final count wrong.

The opposite mistake is harmless. If a copy is *not* noticed, both entries are searched separately, each with its own path
count. **A missed copy costs time, but never changes the result.** So a table may be too
small, or the work may be divided between GPUs, and the sum is still right as long as every path is counted in exactly one place.

This also keeps the table simple when thousands of threads use it at once: if another thread is just writing to a place, the
shared tables skip it.

### Tables shared by all batches

A table that is cleared for each batch misses copies in other batches. From depth 8, the engine therefore keeps *shared
tables*. A shared table collects the positions of one ply from many batches, and only then are they searched. If it fills up
early, its positions are searched right away, and it starts empty again.

At depth 8 there is one shared table, for the positions with three plies left. Deeper searches add more for the plies above it:
two in total at depth 10, three at depth 11, four at depth 12 and seven at depth 16.

### Keeping the entries small

The more positions a table can hold, the later it fills up, and the fewer copies are missed. It pays to store each position in
as few bytes as possible. An entry of a shared table takes 40 bytes:

| Contents | Bytes |
| --- | ---: |
| Position: which squares are occupied | 8 |
| Position: four bits for each of up to 32 pieces | 16 |
| Path count | 4 |
| Its share of the hash table's index | 12 |
| **Total** | **40** |

Castling rights and en passant need no space of their own. Four bits allow 16 codes, but there are only 12 kinds of pieces. The
spare codes mark a rook that may still castle and a pawn that can be captured en passant.

Four bytes are enough for the path count, too. If it would become too large, the position simply gets a second entry.

## 3. Calculate the last two plies

Merging removes most of the tree, but its last plies are by far the largest, so most of the remaining work is there.
Ordinary bulk counting avoids playing the moves of the last ply. gpu-perft avoids most of the moves of the ply before it, too.

Say White is to move with two plies left. We need the number of Black's replies to every White move. We could play each move and
count, but most moves hardly change that number. The engine first counts the replies $N$ that Black would have if White
*passed*. Then it corrects $N$ for the two squares of the move, the one the piece leaves and the one it enters:

$$
\text{replies} = N + P(\text{from}) - P(\text{to})
$$

$P$ is a small number for every square. It says how many replies a white piece on that square takes away from Black, for
example by blocking a rook. It can also be negative, because a piece that can be captured *gives* Black a reply. If the move is a
capture, $P(\text{to})$ also includes the replies of the captured piece, which are now gone.

In the well-known test position *Kiwipete*, Black would have $N = 43$ replies. White's knight on c3 can be captured by the
pawn on b4, so $P(c3) = -1$:

| Move | Calculation | Replies |
| --- | --- | ---: |
| Nc3-b1 | 43 − 1 − 0 | 42 |
| Nc3-b5 | 43 − 1 − 3 | 39 |

$N$ and $P$ are worked out once per position and then used for all of its moves. The engine does not even handle the moves
one by one. It stores $P$ for all 64 squares in six 64-bit words, one for each binary digit, and adds up all destinations of a
piece at once. The stored values are shifted so that they are never negative. For the two squares of a quiet move, the shift
cancels out. Squares with a black piece have a larger shift, so a constant is added for every capture.

```cpp
// Sum of the shifted P over a whole set of squares
int sum(Bitboard set) const {
    int value = 0;
    for (int i = 0; i < 6; ++i)
        value += popcount(p[i] & set) << i;
    return value;
}
```

### Moves that still have to be played

The formula only holds if nothing else changes. It does not cover moves that may affect a check, a pin or the squares around the
black king, some moves along the line of an attacking rook, bishop or queen, and promotions, castling and en passant. These
*irregular* moves are played, and the replies are counted on the new board.

They make up 11% of moves for the start position at depth 9, 29% for Kiwipete at depth 7, and 48% for
[Position 3](https://www.chessprogramming.org/Perft_Results#Position_3) at depth 10. Try both kinds on Kiwipete:

<figure class="pviz" data-viz="bulk"></figure>

The more irregular moves there are, the less the calculation helps. This is our own engine with and without it, on an RTX 4090.
Merging is off, and the times are medians of three runs:

| Position | Every move played | Calculated | Faster |
| --- | ---: | ---: | ---: |
| Start position, depth 9 | 5.63 s | 1.48 s | 3.8× |
| Kiwipete, depth 7 | 0.50 s | 0.20 s | 2.5× |
| Position 3, depth 10 | 2.67 s | 1.97 s | 1.4× |

Some positions have many irregular moves and others none. If every thread played only its own, most of a warp would wait for its busiest
thread. So the 32 threads put these moves into one queue and work through it together.

### The ply before

With three plies left, the engine saves memory instead. It does not write the children as complete positions, but as four
bytes each: which parent, and which move. A second step then plays that move and calculates the last two plies as above. Where
many copies are likely, a small table merges these entries too. To compare two of them, the engine makes both moves and
compares the boards. The path counts are kept in that table.

## 4. Split the search without separating copies

At greater depths, the positions of a ply no longer fit into their table. Then they have to be processed in several groups, one
after the other. Copies in different groups never meet, so everything depends on a good choice of groups.

### Which positions belong together

Equal positions must be in the same group. Choosing the group by the hash of the position does that, but then the next ply
suffers. Two *different* positions can still have the *same child*, and if they are in different groups, that child is searched
twice.

Which positions share children? Take these two, both with Black to move:

- **A:** White has played e4 and Nf3, Black has played e5.
- **B:** White has played e4 and Nf3, Black has played Nc6.

If Black plays Nc6 in A, or e5 in B, the result is the same position. Black's pieces are different in A and B, but **White's
pieces are identical**. Black's move only moves a black piece, and unless it captures something, White's pieces
stay exactly where they are. So if two positions reach the same child without a capture, the side that was *waiting* must have had
the same pieces on the same squares in both.

gpu-perft therefore forms groups by the pieces of the waiting side. Positions with a common child then nearly always
end up in the same group. Only captures cause exceptions.

Here are A and B, together with a second pair:

<figure class="pviz" data-viz="waiting"></figure>

At depth 12 there are 0.99 billion distinct positions after ply 8. With groups chosen by the hash of the
position, the engine searched 3.14 billion there because of missed copies. With groups chosen by the waiting side, it was 1.14 billion.

### Dividing the whole search into parts

From depth 14, forming groups within a ply is no longer enough. The table closest to the start position overflows as
well, and every later ply repeats work. At depth 15, the positions after ply 11 alone would take 29 TB at 40 bytes each. An RTX 4090 has 24 GB.

Instead, the engine runs the whole search many times, and each run counts only some of the paths. Every position **with four plies
left** is assigned to exactly one *part*. Groups divide a single ply, while parts divide the whole search. They become necessary
at depth 14, but the engine already uses them from depth 12. A run handles one part and drops all positions that belong to others. Written as a
recursion, it would look like this:

```cpp
uint64_t perft(const Board& board, int depth, const Part& part) {
    if (depth == 0) return 1;
    if (depth == 4 && !part.contains(board)) return 0;
    if (depth > 4 && cannot_reach(board, part)) return 0;
    // ... as before, with a table that is cleared for each part
}

for (const Part& part : parts)
    total += perft(start, depth, part);
```

Every path passes through exactly one position with four plies left, and that position is in exactly one part. So each path is
counted exactly once.

A more common way to split perft is by the first move. That gives the right sum too, but 1.e4 e5 2.Nf3 and 1.Nf3 e5 2.e4 then
belong to different runs, and everything below them is searched twice. With parts, both paths lead to the same position,
so they meet in the same run.

Compare them in the tiny game. Imagine that it goes on for many plies, so that each triangle stands for a big search. The parts are
chosen at ply 3, where the color of a box shows its part:

<figure class="pviz" data-viz="runs"></figure>

### What a part looks like

A good rule for dividing positions must do two things: keep copies together, and show early which positions can be dropped.

A part is a rule about the pieces of one side, such as "a piece on f3, no pawn on e2". It describes the side that has just
moved, because that side waits during the next ply. As explained above, positions in different parts then rarely have a
child in common.

The rules are made from 48 yes/no questions about that side:

- 24 questions: is there a piece other than a pawn on this square of its first three ranks?
- 24 questions: is there a pawn on this square of its second to fourth rank?

Each part fixes the answers to some of them, 28 at most.

Every run starts from the first move again, so it is important to drop useless positions early, which is the job of
`cannot_reach`. If a part needs a piece on f3 and a pawn on e4, and that side has one move left, at least one of them must already
be there. Before a run, the GPU works backwards from the part and marks which answers can still lead to it after each earlier ply.
Positions with other answers are dropped. This test may keep a useless position, but it must never drop a useful one.

These are the real parts for depth 15, where four plies are left after ply 11 and the rules describe White's pieces. Play some moves
and watch how the questions narrow down the part:

<figure class="pviz" data-viz="map"></figure>

### Choosing the parts

Before the search, a planner estimates how many positions each part has. As long as a part is too large for a card with 24 GB, the
planner splits it with one more question. It prefers questions that divide the positions evenly, and that leave few earlier positions
needed by both halves, since those are searched twice.

To estimate the size of a part, the planner lists what each side could reach by moving alone, and multiplies the two numbers.
It aims for at most 60 million positions with four plies left. That is far less than 24 GB could hold, because a run
needs several tables at the same time. This is why depth 15 needs many more parts than 29 TB divided by 24 GB.

The plan depends only on the start position and the depth. Different machines get the same plan and can work on different parts
without talking to each other.

| Depth | Parts |
| ---: | ---: |
| 12 | 27 |
| 13 | 249 |
| 14 | 2,643 |
| 15 | 20,283 |
| 16 | 119,019 |

Some work is still repeated between parts, but little. At depth 13, the engine searched 92.9 billion positions with three plies
left, and 85.4 billion of them were distinct, so less than 9% were searched again.

Repeating the first plies for every part is not free, though. Dividing earlier would repeat fewer of them, but it would separate more
copies, which costs even more time.

### All four ideas together

This is what happens in one run of a depth 15 search:

| Ply | What the engine does |
| --- | --- |
| 1 to 7 | Searches whole plies in batches, merges copies within each batch, and drops positions that cannot reach the part |
| 8 to 10 | Collects the positions in shared tables, so copies from all batches are merged |
| 11 | The same, and keeps only positions that belong to the part |
| 12 | Merges copies in the last shared table |
| 13 | Stores only the parent and the move, four bytes each, and merges copies within a batch where that pays off |
| 14 and 15 | Calculates the number of continuations, multiplies it by the path count and adds it to the total |

## Getting ready for depth 16

The plan for depth 16 has 119,019 parts. Positions are assigned to parts after ply 12, a move by Black, so here the rules describe Black's pieces. On average, a part stands for more than $5 \cdot 10^{17}$ games.

By the planner's own estimate, parts that stay too large for 24 GB even with
28 questions hold 0.7% of the positions at depth 15, but 23% at depth 16. Without special care, these parts are painfully slow. Four
things help:

- The shared tables start earlier, at nine plies left. Otherwise many batches search the same positions again and fill the table
  below with copies.
- A part that does not fit is divided by one more question, or by hash if there is none left. The plan stays the same, so finished
  parts stay valid.
- The tables finish from the top down, and lower tables take over the memory of finished ones.
- In parts with many questions, merging the four-byte entries with three plies left saves almost nothing. The engine measures this
  on a few batches and then decides whether to do it.

With all four, one part went from over 16 minutes to under 85 seconds on an RTX 4090.

### Running on interruptible machines

A search of this size is cheapest on rented, interruptible GPUs, which can vanish at any moment. We therefore save the exact count
of every finished part in a checkpoint, a text file that is replaced atomically and ends with a checksum. It also holds a
fingerprint of the plan, and counts from a different plan are refused.

The search is divided into 16 slices of about 7,439 parts, and each slice can continue on any other machine. A script rents
the machines, builds the engine, copies the checkpoint back every 30 seconds and replaces machines that are lost.

At the end, the 16 files are combined. The import refuses damaged files and files that disagree about a part:

```bash
./build/gpu-perft --startpos --depth 16 --checkpoint all.txt \
  --import a.txt --import b.txt # ... up to p.txt
```

## The perft 16 run

All 119,019 parts are finished. We ran depths 14 and 15 completely as well, and both match the known values:

| Depth | Result | GPUs | Time |
| ---: | ---: | --- | ---: |
| 14 | 61,885,021,521,585,529,237 | Several GH200 | 1 h 50 min |
| 15 | 2,015,099,950,053,364,471,960 | 2× A100 40 GB | 60 h 42 min |
| **16** | **65,073,183,621,178,338,658,272** | Up to about 110, mostly RTX 5090 | about 18 h |

### The run in numbers

| | |
| --- | --- |
| Time from start to end | About 18 hours, on December 24 and 25, 2026 |
| Total GPU time | About 750 hours |
| Average speed per GPU | About 24,000 trillion nodes/s |
| Peak "nps", all slices together | About 3 exanodes/s ($3 \cdot 10^{18}$) |
| Cost | About $350, estimated from the [rents below](#gpu-comparison) (actual: <span class="mathjax_ignore">$329.06</span>, including a few dollars for benchmarks and comparing different GPUs) |
| Parts | 119,019 in 16 slices, divided after ply 12 |

The program itself reports 418,116 seconds, or 116 hours. That is the sum of the search times of the 16 slices, which ran at the same time
on machines with 1 to 16 GPUs.

At one point, all running slices together reached about 3 exa nodes per second, or 3 quintillion. As before, this "nps" counts all
represented games, not positions the GPUs actually visited.

We kept improving the engine during the run, so the slices ran on different versions of it. Their counts can still be combined: the plan is the
same, and only the way a part is searched has changed, not which games belong to it.

The node count of every part and the logs of all 16 slices are available
[on GitHub](https://github.com/Disservin/gpu-perft/releases/tag/startpos-depth16). The last parts of the first two slices were
finished on a local machine, so they are missing from the logs, but their counts are included.

### How we checked it

- **Known values.** Depths 14 and 15 use the same planned parts and match the published numbers.
- **Repeated parts.** We searched 20 parts of depth 16 again on another GPU, an RTX 4090. All counts were the same. Most of the parts were
  chosen at random, but the slowest ones are not among them.
- **Two estimates from random games.** Each game starts with random moves, and its last plies are counted exactly. The known totals of
  lower depths make the result much more precise. We did this twice with our [mcperft programs](https://github.com/Disservin/gpu-perft/tree/main/mcperft),
  each using a different move generator:
  - *On the GPU, with the engine's own move generator.* About 2.4 billion games give $6.507316 \cdot 10^{22}$. Our exact count is
    $6.5073184 \cdot 10^{22}$, so the estimate is only 0.00004% too low, with a standard error (σ) of 0.00017%. This checks how we split
    the search and merge positions, because the estimate does neither. But it would not notice a mistake in the move generator, which
    both share.
  - *On the CPU, with [chess-library](https://github.com/Disservin/chess-library).* It generates moves with entirely separate code, so it
    covers that gap. It is slower, and 1.3 billion games give a less precise $6.507336 \cdot 10^{22}$. That is 0.00027% too high, with a
    standard error of 0.0011%.

  Both estimates are within 0.3σ of our count.

The most precise older [estimate](https://www.talkchess.com/viewtopic.php?p=970917) we found, about $6.50693 \cdot 10^{22}$, is
0.006% lower than our result. We attribute this to [its random number generator](#why-the-older-estimate-was-too-low).

### Uneven parts and lost machines

The parts were very uneven. The largest one, number 51,291, stands for $5.4 \cdot 10^{19}$ games, almost as many as all of perft 14. It
kept one GPU busy for about 1 hour and 43 minutes. The smallest has only $8.9 \cdot 10^{13}$.

The last part of a slice was often the worst. The first two slices each had one part left when their machines disappeared, and it had to
start over several times. In another slice, eight GPUs waited for the ninth to finish. In total, about 5% of the GPU time in the logs
was spent waiting like this.

Not every machine worked, either. On some, the engine did not compile, and others were gone before the search had started.

## Why the older estimate was too low

The most precise [estimate of perft 16](https://www.talkchess.com/viewtopic.php?p=970917) that was known is by Ajedrecista, who averaged 1,700
runs of GNU Chess 5.50 with 871 days of CPU time. It is 0.0059% below our count, about 62 times its stated error. At first we
suspected our own count, so we took a look at the GNU Chess code from 2013, in particular its `perftmc` command.

`perftmc 16` searches the first four plies completely. After that, it plays one random move per ply and multiplies the
numbers of legal moves. This is correct on average, but only if every move is equally likely. The
[source code](https://web.archive.org/web/2014/http://hardy.uhasselt.be/Toga/gnuchess-release/) picks the move like this:

```c
r=rand();
k=r%movelist->gencnt;
```

The output of the runs has the number format of the Windows version, and there `rand()` has two weaknesses. The first makes the
estimate too low, and the second makes it look more precise than it is.

### Some moves are chosen too often

On Windows, `rand()` returns one of 32,768 values, which can rarely be divided evenly among the legal moves. With 25 moves,
$32768 = 25 \cdot 1310 + 18$: every move gets 1,310 values, and the 18 left over go to the first 18 moves in the list. Those are chosen
about 0.08% more often than the last seven. This is known as *modulo bias*. In general, with $n$ legal moves, the move at position $k$
(counted from 0) has the probability

$$
p_k = \begin{cases} \dfrac{\lfloor 32768 / n \rfloor + 1}{32768} & \text{if } k < 32768 \bmod n \\[2ex] \dfrac{\lfloor 32768 / n \rfloor}{32768} & \text{otherwise} \end{cases}
$$

instead of the fair $1/n$. GNU Chess lists knight and king moves first and most pawn moves near the end, and the favored moves turn out to
lead to slightly fewer games on average. More runs do not help, because they all lean the same way.

We can calculate the size of this error without running GNU Chess. We play random games with fair moves, then count each one as often as
GNU Chess would have played it. If $n_i$ is the number of legal moves at ply $i$, and $k_i$ the position of the chosen move in GNU
Chess's list, each game gives two numbers:

$$
W = n_1 \cdot n_2 \cdots n_{16}, \qquad r = \prod_{i=5}^{15} \frac{p_{k_i}}{1/n_i} = \prod_{i=5}^{15} n_i \, p_{k_i}
$$

$W$ is the usual estimate from one game, and $r = 1.001$ means that GNU Chess would play this game 0.1% more often than a fair program. Only
plies 5 to 15 matter for $r$: the first four are searched completely, and the moves of the last one are only counted. Over many games, the
average of $W$ approaches the true perft 16, and the average of $W \cdot r$ approaches what GNU Chess gets. The relative error is

$$
b = \frac{\text{average of } W \cdot r \; - \; \text{average of } W}{\text{average of } W}
$$

About 106 million games give $b = -0.00546\%$, with a standard error of 0.00004%. We did the same for depth 14, where Ajedrecista
published an [older estimate](https://talkchess.com/viewtopic.php?p=453182):

| Depth | Error expected from `rand() % n` | Actual error of the published estimate |
| ---: | ---: | ---: |
| 14 | −0.0047% | −0.0039% ± 0.0010% |
| 16 | −0.0055% | −0.0059% |

The exact value of depth 14 has long been known, so the error shows up there without relying on our depth 16 result. That estimate was made
with an earlier version of GNU Chess, and we assume that it picks its moves the same way.

At depth 16, we can now divide the error out:

$$
\frac{6.506933 \cdot 10^{22}}{1 - 0.0000546} \approx 6.507288 \cdot 10^{22}
$$

This is only 0.0005% below our count of $6.507318 \cdot 10^{22}$, but that is still almost five times the stated standard error of 0.0001%.

### The random numbers repeat

The stated error is too small, because it assumes that all games are independent. This `rand()` starts over after $2^{31}$ numbers, about
2.1 billion. The runs needed about 34 trillion, so they went through the same cycle about 16,000 times.

The repeated numbers are almost always used after a different opening, but the results are still slightly similar. For example, when two
positions have the same number of legal moves, the same random number picks the same place in the list. So some stretches of the cycle
tend to give high results and others low ones, whatever the opening. More runs do not average that out, because they use the same numbers
again.

To measure this, we rebuilt the Windows `rand()` and played games after different openings with the same random numbers. For each game,
$x = W / \overline{W} - 1$ says how far its result is from the average $\overline{W}$. We multiply the $x$ of two games and average over many
such pairs. This gives zero for unrelated games, and a positive number if the two tend to be high or low together.

We call this average $C_d$ when the second game starts $d$ numbers later in the cycle.  
For the same starting point, $C_0 \approx 0.0098$.
Each game uses up to 11 numbers, so games that start up to 10 apart share some of them and are similar, too. The second game can start
before or after the first, so these distances count twice:

$$
S = C_0 + 2 \sum_{d=1}^{10} C_d \approx 0.0414
$$

Normally, the standard error of an average is the square root of the variance divided by the number of independent values. Here, $S$ takes
the place of the variance, and instead of the number of games, only the $2^{31}$ starting points in the cycle count:

$$
\sigma_\text{repeat} = \sqrt{\frac{S}{2^{31}}} \approx 0.00044\%
$$

The 0.0001% stated by Ajedrecista is what we also calculate for independent games, so it does not include the repeats yet. The two parts add
up as squares:

$$
\sigma = \sqrt{(0.0001\%)^2 + (0.00044\%)^2} \approx 0.00045\%
$$

This assumes that distant parts of the cycle are unrelated, which is not quite true for such a simple generator. When we also compared
starting points 1/16 of the cycle apart, and multiples of that, the error only grew to about 0.0005%.

### The corrected estimate

The last column shows how many standard errors the estimate is away from our exact count. Anything between about −2 and 2 is normal:

| What we correct | Difference | Standard error | In standard errors |
| --- | ---: | ---: | ---: |
| Nothing, as published | −0.00592% | 0.000095% | −62 |
| Only the standard error (repeating numbers) | −0.00592% | 0.00045% | −13 |
| Only the value (modulo bias) | −0.00046% | 0.000095% | −4.8 |
| Both | −0.00046% | 0.00045% | **−1.0** |

Both corrections are needed. With only the larger standard error, the published value would still be 13 standard errors too low. With only
the modulo bias removed, it would be almost 5 too low.

Our own two estimates need no correction, and they agree with the count as well:

| Estimate | Difference | Standard error | In standard errors |
| --- | ---: | ---: | ---: |
| On the GPU | −0.00004% | 0.00017% | −0.2 |
| With chess-library | +0.00027% | 0.0011% | +0.2 |

## GPU comparison

**For the perft 16 run, we rented mostly RTX 5090s.** The RTX PRO 6000 is the fastest single card we tested, but it costs about
twice as much and is far from twice as fast.

These are complete searches from the start position on one GPU:

| | RTX 4090 | RTX 5090 | RTX PRO 6000 | GH200 |
| --- | ---: | ---: | ---: | ---: |
| Memory | 24 GB | 32 GB | 96 GB | 120 GB |
| Depth 10 | 1.74 s | 1.11 s | **0.968 s** | 2.58 s |
| Depth 11 | 14.2 s | 11.0 s | **9.91 s** | – |
| Depth 12 | 154 s | 119 s | **107 s** | – |

More memory alone does not help much. The GH200 has the most and is the slowest, and the RTX PRO 6000 is only 11% faster than the
RTX 5090 at depth 12. That is the benefit of dividing the search into parts: they are made to fit into 24 GB. At depth 16, where
many parts are still too large for that, the lead of the RTX PRO 6000 grew to about 36% in measurements from the start of the run.

What counts for a long run is the work done per dollar. The parts are independent, so two cheap cards are as good as one that is
twice as fast:

| Depth 16 | RTX 4090 | RTX 5090 | RTX PRO 6000 |
| --- | ---: | ---: | ---: |
| Speed, RTX 5090 = 1 | 0.78 | 1 | **1.36** |
| Rent per hour | **$0.36** | $0.47 | $0.99 |
| Work per dollar, RTX 5090 = 1 | **1.0** | **1.0** | 0.64 |
| GPU hours for all parts | 960 | 750 | **550** |
| Rent for all parts | **$350** | **$350** | $550 |

The RTX 4090 gives the same value, but needs more cards for the same finishing time, and more parts overflow its 24 GB. It is a
good choice if it is cheap, or if you already own one.

> Rents are the median of the interruptible offers on [Vast.ai](https://vast.ai) on December 25, 2026, and change all the time. The speeds
> are rough. The 750 hours are those of our depth 16 run, which used almost only RTX 5090s. The other two columns are calculated from it. The
> RTX 4090 was timed on only 60 parts, and the RTX PRO 6000 is compared with the RTX 5090 using measurements from the
> start of the run. The shorter searches come from
> different versions of the engine. We have not tested data center cards such as the H100 or B200.
{: .prompt-warning }

## Estimating perft 17

Perft 17 should be about $2 \cdot 10^{24}$ games. We have not run any of it, but we can estimate what it would take.

From depth 13 to 16, each further depth took about 13 times as long on average, and the factor seems to be growing. Depth 16
took about 750 GPU hours, mostly on RTX 5090s. At $0.47 per hour, depth 17 would need:

| | Time factor | GPU hours | On 100 GPUs | Rent |
| --- | ---: | ---: | ---: | ---: |
| Same growth as before | 13× | 9,800 | 4 days | $4,600 |
| Growth keeps rising | 17× | 12,800 | 5 days | $6,000 |
| Pessimistic guess | 25× | 18,800 | 8 days | $8,800 |

On a single RTX 5090, that is one to two years.

The factor could grow because the search gets harder to divide. Our planner divides depth 17 into 706,510 parts, about six times as many as for depth 16. But
by its own estimate, about three quarters of the positions would be in parts that are still too large, compared with less than
a quarter at depth 16. Such parts have to be divided further during the search, and that repeats work.

Before starting, we would need a way to divide the search that
still works when 28 questions are not enough. One option is to write positions to host memory in order and read them back later,
instead of looking them up there. We have not tried that yet.

## Compared with perft_gpu_2026

[perft_gpu_2026](https://github.com/ankan-ban/perft_gpu_2026) by Ankan Banerjee is a very fast engine, and gpu-perft owes a
lot to it. The breadth-first search in batches and the idea of handling the last two plies in one step come from there, and
parts of our move generation are still adapted from it.

Both search breadth-first on the GPU and merge equal positions. They differ in almost everything around that:

| | perft_gpu_2026 | gpu-perft |
| --- | --- | --- |
| **Top of the tree** | Recursion on the CPU, which starts one GPU search per position | GPU from the start position |
| **Tables store** | The answer below a position | The number of paths to a position |
| **Results** | Passed back up, ply by ply | Added to a total at the last ply |
| **Equality** | Hash: 128-bit Zobrist, reduced to 64 bits for the last two tables | Full board comparison |
| **When a table is full** | GPU entries are overwritten; CPU tables never evict, but stop accepting entries | Positions are searched, then the table is emptied |
| **Last two plies** | Plays each move, then counts replies | Calculates most of them from $N$ and $P$ |
| **Sliding pieces** | Magic bitboards, mostly table lookups | Bit operations on whole sets |
| **Writing children** | Counts all children first, then divides them evenly between threads | Each warp reserves space when it needs it |
| **Larger than memory** | Loses some answers, plus tables in system memory | Divides the search into parts |
| **Scaling** | One GPU | Several GPUs and machines, with checkpoints |

### What this changes in practice

Storing answers has a real advantage: an answer stays useful for as long as it stays in the
table, and also between searches. But each search must keep all of its plies in memory until the answers have
been passed back up. perft_gpu_2026 also removes copies within a ply, but only among the positions of the current GPU
search. An answer that has been overwritten has to be calculated again. With path counts, everything collected in a table
is merged *before* it is searched.

The top of the tree is handled differently, too. With the recommended launch depth of 8, perft_gpu_2026 starts a separate GPU search for each position
with eight plies left that its CPU table does not know. Those searches share work only through answers that are still in
the GPU tables. gpu-perft collects such positions in shared tables and expands them together.

The two engines also compare positions differently. The original
[perft_gpu](https://github.com/ankan-ban/perft_gpu) compares all 128 bits of its hash. With roughly
$N = 4.5 \cdot 10^{14}$ different positions to look up at depth 16 (our extrapolation), the chance of a collision is about

$$
\frac{N^2}{2 \cdot 2^{128}} \approx 3 \cdot 10^{-10}
$$

That is tiny, but there is no published value to check against, so we compare the full board.
A hash alone would probably not make gpu-perft faster either. Its tables hold positions that still have to be searched, so
the board must be stored anyway. Each slot also holds 32 bits of the hash, so a different position is almost always
rejected without reading its board.

### Measured times

Start position on the same RTX 4090, with the current version of both programs:

| Depth | gpu-perft | perft_gpu_2026 | Ratio |
| ---: | ---: | ---: | ---: |
| 8 | 0.200 s | **0.016 s** | 0.08× |
| 9 | 0.304 s | **0.214 s** | 0.70× |
| 10 | **1.32 s** | 2.97 s | 2.3× |
| 11 | **11.3 s** | 40.9 s | 3.6× |

At depth 12, gpu-perft reaches 428 trillion nodes per second, but that counts all represented games. The GPU never visits most of
them.

> The two programs do not time the same thing. Our times include about 0.15 s of CUDA startup, which dominates at depth 8.
> perft_gpu_2026 leaves out its startup and table allocation, and it benefits from the entries of the lower depths it searches
> first. All times are medians of three runs, except for a single perft_gpu_2026 run at depth 11. The
> [README](https://github.com/Disservin/gpu-perft) has the details.
{: .prompt-warning }

For shallow searches, perft_gpu_2026 is the better choice. gpu-perft pulls ahead with depth, as
merging saves more.

Both engines have also completed depth 14, but on different hardware, so the times cannot be compared directly. The README of
perft_gpu_2026 lists 99,957 seconds, almost 28 hours, on one RTX PRO 6000. Ours took 1 hour and 50 minutes on several GH200s.

## A bug in perft_gpu_2026

While benchmarking against perft_gpu_2026, we found a position that it counts wrong:

```text
8/8/8/1PpP3r/1K5k/8/5pP1/1R6 w - c6 0 5
```

Black has just played c7-c5 and gives check with that pawn. White can capture it en passant in two ways, bxc6 and dxc6. The engine
counts them as one move:

| Depth | perft_gpu_2026 | Correct |
| ---: | ---: | ---: |
| 1 | **8** | 9 |
| 2 | 133 | 133 |
| 3 | 2,294 | 2,294 |

The function that counts the moves out of check collects the captures as a set of *destination* squares. Both captures end on c6, so
the set contains one square instead of two. The fix is to count each direction separately:

```diff
-epSources |= ((chance == WHITE) ? northEastOne(myPawns) : southEastOne(myPawns)) & enPassentTarget;
+nMoves += popCount(epSources);
+epSources = ((chance == WHITE) ? northEastOne(myPawns) : southEastOne(myPawns)) & enPassentTarget;
 nMoves += popCount(epSources);
```

Only the count at the last ply is affected. The deeper searches above are right because they list the moves from this position
with another function, which handles both captures. A deeper search would still be wrong if such a position came up at
its last ply. This is rare: it takes a check by a pawn that has just moved two squares, with an enemy pawn on each side of it.

The bug is still there in commit `9983668` from November 2026.

## CPU and host memory

perft_gpu_2026 uses them only for the top of the tree. The CPU walks through the first plies and starts
a GPU search for each position it reaches, usually with eight plies left. The result goes into a table in host memory, the normal
memory of the computer, so the same search rarely has to run twice. That works well: there is only one lookup for each GPU search,
so it does not matter that host memory is slow to reach.

gpu-perft has no use for such a table. It keeps the top of the tree on the GPU as well, where equal positions are merged
*before* they are searched. There are no finished results to look up later.

What we run out of is space for the positions further down, and there the host cannot help much. Every new position has to be
looked up at a random place, and host memory is too slow for that. On our PC with an RTX 4090, the GPU can access its own memory at
about 900 GB/s, but host memory only at 13 GB/s. Newer PCs are a few times faster, which is still far behind. Host memory would
be too small as well: at depth 15, the positions after ply 11 take 29 TB.

The CPU itself would not add much either. Without merging, our simple CPU perft counts about 350 million nodes per second on one
core of a Ryzen 9 5950X. The RTX 4090 counts about 1,780 billion. Even 16 cores with perfect scaling would add only about 0.3%.

## Credits

Thanks to Ankan Banerjee for [perft_gpu_2026](https://github.com/ankan-ban/perft_gpu_2026) and for the GPU perft work
before it, which this project builds on. The known totals are listed in the
[Chess Programming Wiki](https://www.chessprogramming.org/Perft_Results) and in [OEIS A048987](https://oeis.org/A048987).
gpu-perft is available on [GitHub](https://github.com/Disservin/gpu-perft) under the MIT License.

This post was written with the assistance of an LLM.
