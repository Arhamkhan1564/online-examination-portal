# ExamDesk: Parallel computing extension

## Architecture
The original website, CSS, fonts, exam timing, role checks, question format and student workflow are unchanged. The teacher's submissions and objective-only result-publication paths now use a batch scorer. The local Node server injects a native OpenMP adapter; the hosted Cloudflare runtime deliberately keeps its sequential implementation. Individual submissions and manual written grading remain sequential.

The server reads authorized records and parses answers, starts one native child process, sends a compact text matrix over stdin, and receives one integer mark per student over stdout. The C engine uses OpenMP parallel for with static scheduling: each thread scores different students, shares read-only keys and writes only its own output slots. The implicit barrier completes before results are returned. Only the server writes SQLite transactions. The adapter limits concurrent native processes, times out failed children, and falls back to sequential scoring if needed.

## Build and run
Node.js 24+, GNU Make, GCC with OpenMP (Linux/WSL recommended; macOS use make CC=gcc-<installed-version>).

    make
    make test
    make bench THREADS=4
    node exam/verify.mjs
    node exam/local.mjs

Open http://localhost:3000. Set EXAM_THREADS=4 before starting to select 1–8 native threads (default 4). Build on the target OS. No npm install is needed for the standalone server.

## Evidence
The native kernel and adapter tests passed locally on 200 mixed submissions, including missing answers and written questions. The benchmark compares the same function at one and four threads, verifies every result, and records best-of-five warmed timings for 200 and 200,000 synthetic submissions of 100 questions. See logs/timing.txt. Timings are kernel-only and exclude serialization, IPC, process startup, database and HTTP; the large batch is a stress workload, not real enrollment. Run on the presentation computer. Small batches may be slower end to end. The existing 200-session HTTP test still needs to be rerun with Node 24+; full portal and hosted deployment were not verified in the preparation environment.

## Viva
OpenMP is a shared-memory CPU paradigm. Static scheduling assigns rows; loop-local sums and disjoint output slots avoid shared writes. The barrier waits for all threads. Node/C IPC uses stdin/stdout pipes. Speedup = T1/Tp; efficiency = speedup/p. Amdahl's law: S(p)=1/((1-f)+f/p). If f=0.8 and p=4, theoretical speedup is 2.5x. Bottlenecks are database writes, HTTP, text parsing, process startup and memory bandwidth. Allocations are freed on exit; tests are evidence, not proof of absence of races, leaks or deadlocks.
