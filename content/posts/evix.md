---
title: "Nix Evaluation Is a Scheduling Problem"
description: "Why I built Evix, and my ramblings on Nix evaluation"
date: "2026-07-30"
keywords: ["nix", "rust", "programming"]
---

[a crate for that]: https://crates.io/crates/cognos

Most, if not all, Nix tools I build (or at least consider building) eventually
want to do one little, _very boring_ thing. They want _a list of derivations an
expression produces_, and, well, they need to find a way to get it. Not
necessarily a build log---I've got [a crate for that] already and those are
relatively trivial to parse---and not a closure, but **a list of jobs**. Those
usually require their attribute paths, names, systems, `.drv` paths and outputs
to be visible, and _if_ you're building something like Hydra, then you need
those before you can decide what to build, i.e., those are the things a CI
system needs before it can decide what changed. While I haven't quite tried it,
those are also things I imagine a deployment tool needs before it can decide
whether the graph in front of it is the same abomination and/or deployment
abstraction it saw five minutes ago.

This isn't exactly a problem statement, but it's more or less the problem I've
had. It _sounds_ like a one-time cost. Eventually, however, you realize that it
isn't. You also realize that it's about the inner loop. _If_ you don't realize
what it's about, then you make the same mistake I did and think to yourself
about how TRULY intelligent you are and how you could totally, DEFINITELY get
away with re-using the same hacks over and over again.

I think the first time I used this model was in my NixOS configuration's CI,
where I combined `nix-eval-jobs` with `jq` and then passed the list to Nix to
build my things. The important distinction here is that a CI system asks on
every push. A fleet of `nixosConfigurations` asks once per host, then again when
you only care about one system, then again when you want a proper diff. A
watcher asks after each file write. A daemon asks because a separate command
invocation forgot what the previous one already learned. And evaluating a real
flake is not free either. It is thousands of attributes, lazy thunks waking up
(just enough to hurt you), and a wall-clock cost you notice mostly because you
pay it again for the next question. Now let me state the obvious: Nix's eval
cache _**sucks**_. And I can tell you that I am not interested in a cache-shaped
_thing_ that's masquerading as one. Although Evix sidesteps that too. Just
because.

For a very long time I thought that my complaint was that evaluation was slow
(it is) and that the output was annoying to parse (it is). It's roughly the same
kind of experience as having an entire piano fall on top of your head while
taking a nice little evening stroll, but that's not what ruins my day. What
annoys me the most is _not_ having a gravitationally challenged piano decide to
ruin my evening stroll, but the fact that the program doing the evaluation had
already built the interesting structure, printed a representation of it, and
then died. Naturally, the graph died with it. Go figure.

When I started calling `jq` (which I'm not a huge fan of), I slowly started to
grow suspicious that the tool I was using was... wrong. As I've mentioned, I
initially started by slapping `nix-eval-jobs` on top of my problems and I _do
not_ want to lead you to think it is bad software,[^1] but it's pretty much
_not_ what I was looking for. There were still a lot of annoying gaps that would
take too long to fill via traditional means and I _know_ it'd suck to do so
because C++ sucks. Anyway, my point is that it's a relatively good tool for
finding what a Nix job evaluator should find and [Evix] still leans on it in
benchmarks because I acknowledge it, and I strive to create something _better_
than it.

[^1]: I'm pointing this out so that you don't mistakenly think that I'm
    inherently negative about every project I aim to replace. I do have my
    reservations about `nix-eval-jobs` and some of its development, but it would
    be too easy to dishonestly tell you _Evix is good because nix-eval-jobs is
    bad_ and, well, that's not what I'm interested in doing here. The main
    difference between the two projects ultimately boils down to the fact that
    my eyes are on a different boundary. I wish to evaluate, keep the graph,
    answer typed questions and let work happen on machines that are not
    necessarily this one. Hope it is clear that this is not me telling you to
    drop `nix-eval-jobs` because it is bad; this is me telling you why Evix
    exists and how it operates under different assumptions for an ultimately
    larger scope. Namely, my needs. Maybe even yours.

## Enter, Evix

[Evix]: https://github.com/manic-systems/evix
[Circus]: https://github.com/manic-systems/circus
[nix-bindings]: https://github.com/notashelf/nix-bindings
[session]: https://github.com/manic-systems/evix/blob/v2.0.0/crates/evix/src/session.rs

Evix is what I wrote to solve my general woes around structured and persistent
evaluations. It is a library-first async Nix evaluation engine that evaluates
flakes, files or inline expressions through the Nix C API, via my very own
[nix-bindings], and reports derivations as typed events. There exists a CLI too,
in case you want to replace `nix-eval-jobs` in your CI setups, but despite being
very useful, it is _not_ the center of my design. The center is the embeddable
_library API_ and [`Session`][session]: a long-lived evaluation object that can
stream the first run, retain the graph, answer queries, compute diffs, and watch
local inputs for changes. The daemon is complementary, and it is ultimately just
that idea moved behind a Unix socket so separate command invocations can share a
warm session instead of re-enacting the fall of man every time you type a new
command.

As much as I want to replace Nix, Evix is not a Nix replacement and I haven't
replaced Nix _yet_. Evix is, most simply put, the architecture around
evaluation: process isolation, scheduling, backpressure, event accumulation,
daemon state, remote workers, and enough respect for the C API that I do not
have to scrape a terminal and call it data or torture myself with the C++ API.
If there is a technical marvel here, it is not that I discovered fire. No, I was
not there to discover fire (I'm not that old), but the parts of Evix are quite
interesting nevertheless. Most of them, mundane and sharp-edged, line up into a
proper model where Nix evaluation becomes something more reliable and something
you can pretty much _hold on to_---for lack of a better term.

## One Value, One Event

If you're not bored with me yet, I'd like to describe the model to you. Maybe
you'll find it interesting, or maybe you've got better ideas than me and you'll
help develop mine. In either case, I would like to spend the rest of this post
talking about how Evix operates.

The model starts smaller than what you might expect. A worker does not walk a
whole flake as many tools do, as I've come to observe. It evaluates one
attribute path and returns one event. Hand it `packages.x86_64-linux.hello` and
it navigates from the root value to that path through the Nix C API,
auto-calling functions on the way when the configured arguments make that
possible. Then it asks what it found. If the value is a derivation, Evix reads
the derivation name, `system`, `.drv` path, outputs and any Hydra-style
`constituents`. If requested, it also reads the `meta` attribute, looks up input
derivations in the `.drv` file and registers GC roots. If the value is an
attribute set that isn't a derivation, Evix does not recursively disappear into
it. It returns the child names to visit as an event. If forcing the value
throws, that is an error event. Nonfatal errors are part of the stream, not a
reason to throw away the whole run.

That last sentence is more important than it looks. A large Nix graph is not a
Victorian---or 19th-century Ottoman---novel where every character has to survive
until the last chapter. One bad package should not erase the packages next to
it. Errors need names and paths and enough structure that a caller (and
consequently, you) can decide what to do with them. A byte stream can tell you
something went wrong. A typed event can tell you where it went wrong and still
let the rest of the graph arrive. Everybody wins!

It helps to see the thing Evix is walking. A flake output is usually a tree of
attribute sets with derivations at the leaves, trimmed down to something like
this:

```text
.#                       root; always recursed into
├─ packages
│  ├─ x86_64-linux       attrset    (expand: one work item per child)
│  │  ├─ hello           derivation (leaf)  hello-2.12.1
│  │  ├─ git             derivation (leaf)  git-2.45.2
│  │  └─ ripgrep         derivation (leaf)  ripgrep-14.1.0
│  └─ aarch64-linux      attrset
│     ├─ hello           derivation (leaf)
│     └─ firefox         derivation (leaf)
└─ devShells
   └─ x86_64-linux
      └─ default         derivation (leaf)
```

Behold my artistic skills! The recursion does not live inside a call stack that
one worker owns. It lives in a queue. The coordinator seeds the queue with the
root path. A worker pulls a path, evaluates it, and returns an event. An attrset
event adds more paths to the queue. A derivation event is terminal. An error
event is terminal for that path. The run ends when the queue is empty and no
worker is busy.

Walked as a queue rather than a private recursion, that tree drains roughly like
this with `--force-recurse`, in whatever order the workers happen to answer:

```text
queue: [ .# ]
  .#                            attrset    -> enqueue packages, devShells
  packages                      attrset    -> enqueue packages.x86_64-linux, ...
  packages.x86_64-linux         attrset    -> enqueue ...hello, ...git, ...ripgrep
  packages.x86_64-linux.hello   derivation -> emit; enqueue nothing
  packages.x86_64-linux.git     derivation -> emit; enqueue nothing
  ...
empty queue, nothing in flight  -> we're done
```

> **Note:** Evix does not recurse into every attrset by default. It follows the
> same basic idea tools like this usually follow: recurse at the root, and
> recurse into attrsets that opt in with `recurseForDerivations = true`. There
> is a `--force-recurse` option for the times you really do want to kick down
> every door, but the default is _less_ stupid. Nixpkgs has many rooms. Some
> contain jobs. Some contain machinery. Some contain things that make you regret
> curiosity as a concept and think about the poor cats.

The important invariant, which I call important because it caused many breakages
and a lot of pain, is that the answer is a graph keyed by attribute path, not by
the order events happened to arrive. One worker and four workers should produce
the same graph. Naturally, local workers and remote workers should feed the same
accumulator. The event stream is temporal because programs live in time, but the
resulting graph is not supposed to depend on scheduler luck. That is the licence
to use parallelism.[^2]

[^2]: [We used to have good things](https://www.imdb.com/title/tt0097742/).

[benchmark results]: https://github.com/manic-systems/evix/blob/v2.0.0/bench/results.md
[benchmark script]: https://github.com/manic-systems/evix/blob/v2.0.0/bench/bench.sh

It's also worth talking about Evix's benchmark suite. I've _yet_ to benchmark
Evix in more advanced production scenarios, but on the current _toy_[^3]
benchmark fixture, which is designed to measure scheduling and evaluation
overhead rather than build time, Evix with one local worker sits around 318 ms,
four local workers around 198 ms, and eight local workers around 216 ms.
`nix-eval-jobs` with four workers is around 359 ms on the same fixture.
Remote-only evaluation over loopback with four workers lands around 269 ms.[^4]
Do not read those [benchmark results] as a universal law. The [benchmark script]
asks `nix-eval-jobs` to register GC roots but doesn't ask Evix to do the same.
The fixture is rather cheap, so overheads are loud and real flakes will move the
constants around. Read them as evidence that the session, graph and distribution
model are not bought with a throughput tax large enough to make the project
silly.

[^3]: Anyone who's experienced in Nix will be able to tell you that it's a _bad_
    benchmark suite. Admittedly I haven't thought too much about benchmarking
    and I _probably_ should test with real-life scenarios sooner than later.

[^4]: The benchmark fixture is a stinky pile of trivial derivations whose `.drv`
    paths are computed but never built. There is no I/O-heavy build hiding
    scheduler overhead. The daemon numbers are also worth reading carefully: a
    warm query inside the library is a map scan, but the CLI still pays for
    daemon IPC, serialization, and writing output. Full-output queries are not
    magic. A full warm query averaged 345 ms. Filtering by the `n0` attribute
    prefix took just 99 ms. Narrow queries are where the warm graph starts to
    feel like cheating, because you're doing neither the evaluation nor all that
    I/O.

## Processes, Not Threads

If you have ever watched a Nix evaluation climb past the memory you have and get
killed three-quarters of the way through, taking the whole run with it, this is
the part that concerns you.[^5] Evix workers are subprocesses, not threads. The
host process owns the queue and the warm graph. Each worker owns its Nix
context, store handle, eval state and root value. The boundary is crude in the
way Unix is crude, which is to say it is one of the few crude things in
computing that still works. I also have a few _crass_ things to say about it
all.

[^5]: It concerns me _so much_, in fact, that I have Nix cgrouped to limit how
    much CPU, RAM and I/O it can use thanks to systemd's cgroup controls.
    Without it, Nix evaluation _regularly_ kills low-end machines that I happen
    to have the misfortune of rebuilding on.

After each attribute, the worker checks its maximum resident set size (RSS)
against a configured limit, 4 GiB by default. If the worker is over the line, it
returns a `Restart` status and exits. The coordinator (or the remote service for
a remote worker) goes ahead and spawns a fresh worker. The queue stays the same.
The graph is in the coordinator, so the graph survives. The worker's heap is in
the worker, so the leak does not become some kind of a blood oath the host
process has to honor forever. This is _especially_ important if you're
interested in embedding. By default, local workers re-exec the embedding binary
with `EVIX_WORKER` set. To enter the worker protocol, call
`evix::run_worker_if_requested()` at the start of `main` and return from `main`
if it returns `Ok(true)`. If your host program cannot or should not re-exec
itself, you can point `ConfigBuilder::worker_exe` at a dedicated worker
executable instead. The worker protocol is still the same: setup message, work
path, event, status. The magic is mostly refusing to make the embedding process
also be the place where libnix gets to leak memory for sport.

One footnote worth keeping around before I wrap up this section is that the
memory check happens between attributes. It catches the common case where a
worker grows over many paths, BUT it does not save you from one attribute that
detonates mid-force before control returns to the check. Evix can time out an
item, abort a worker and reconnect. It can report stderr. It can keep the host
alive. It cannot make libnix interruption into a property it does not have. I'm
a poor man. All I've got is a process boundary and an RSS check. Different
budgets, I guess.

## The Session Is The Product

The first version of the idea that evolved into the Evix of today could be
explained roughly as "evaluate once, keep the graph." That is, well, still true,
but the current model is more precise: an evaluation configuration opens a
`Session`; the session streams the initial event log once; draining that stream
populates warm state; queries and diffs operate on that warm state until you
replace it. This sounds like API trivia, which I'd love to provide, but it is
genuinely important because it basically changes the shape of the programs you
can write. A CLI pipeline gives you a list. A session gives you memory and
identity. The graph is a `HashMap` keyed by attribute path, with derivation
records as values. A query is a filter over that graph: systems, attribute
prefixes, exact attrs, names, `.drv` paths, include patterns, exclude patterns.
A diff is a fresh evaluation compared with the previous graph; if the same
attribute path points to a different `.drv` path, Evix treats it as a remove and
an add. Something something the Ship of Theseus something.

The library API exposes that more directly. `Session::stream` is single-use
_because the initial evaluation is single-use_. `Session::query_snapshot` reads
the warm graph. `Session::diff_once` re-evaluates and swaps in the new graph.
`Session::watch` does the same lil' dance after fs notifications for local files
and local flake inputs. It can also handle the initial evaluation itself. The
bounded variants of `stream` and `watch` exist because embedders sometimes need
backpressure, as one does, and unbounded channels are a nice way to turn "my
stdout is slow" into "honey, why is my process enormous?" Ask me how I know.
Actually, please don't.

### The Daemon(host)

The daemon is a thin extension of the same idea as Evix. It listens on a Unix
socket, keeps a small registry of warm sessions, and keys them by the evaluation
config: input, arguments, Nix options, worker count, memory limit, remote
endpoints, metadata flags, the whole boring lot. It's also primed to do a lot
more.

Actually, the idea for the daemon comes from our goal in [Circus] to distribute
_not only builds_, _but evaluation as well_. A cache that ignores the
configuration is not a cache; it is a liar with good latency. If you evaluate
with one set of overrides and query with another, you should get a miss, not a
beautifully fast wrong answer. Similarly, a cache is not a proper cache if it's
not a cache according to a different machine.

Alongside the daemon, there exist a few other `evix` commands to wrap Evix's
excellent (if I may say so myself) library interface:

- `evix eval` evaluates once and streams NDJSON. If the daemon is available, it
  can also leave a warm session behind.
- `evix query` asks an already warm daemon session for a filtered snapshot.
- `evix diff` re-evaluates and compares against the daemon's warm graph.
- `evix watch` evaluates a local file or flake and emits diffs as watched inputs
  change.
- `evix worker` starts a remote worker service.
- `evix daemon` starts the Unix-socket daemon explicitly, if you do not want the
  CLI to pretend all of this happens by divine intervention.

[Manic Systems]: https://github.com/manic-systems

So my point is that Evix is _not merely a faster way to print the same list_. It
is a way to keep the evaluated graph resident long enough that follow-up
questions become ordinary program operations. It also isn't a `nix eval`
wrapper. Evix was specifically designed for [Circus], the (hopefully
futureproof) CI I am working on at [Manic Systems], where the difference between
"wait for both evaluations" and "ask the already evaluated world what changed"
is critical for our use case. The latter is a much nicer sentence to live
inside---it's also a nicer way of doing what Hydra does, and more reliable too.

## Workers That Aren't Here (They Are On Strike)

A worker is an odd little thing that I decided to mirror from Circus'
distributed _agents_ design/concept where a worker _receives an attribute path
and returns an event_. Once you phrase it that way, there is no deep reason it
has to be on the same machine as the coordinator---similar to Circus' agents.
This is where Evix stops being a local optimization and starts looking like a
scheduler in the old-fashioned sense. It has a queue, and opinions about who
should do what. Remote workers are TCP services speaking Cap'n Proto messages.
Remember when I said distributed evaluation? Yeah, that's exactly it.

A connection opens with a setup handshake containing the evaluation config,
protocol version, token, and expected store directory. Then it repeats the small
loop: `Work(path)` goes out, `Event` and `Status` come back. `TCP_NODELAY` is
set because the protocol is one tiny request-response per attribute, and Nagle's
algorithm is what happens when the network stack decides your latency profile
should be a moral lesson.[^6]

[^6]: While implementing remote workers for Evix, I spent an afternoon or two
    absolutely _convinced_ that I had written a deadlock because the remote
    benchmark was catastrophically slower than the local one. I mean, the
    numbers were off the charts. The program was fine. The socket was patiently
    batching tiny messages in exactly the way TCP was allowed to do. One little
    code review from a friend, one `setsockopt`, a little less dignity, and the
    numbers looked sane again. Oh joy.

Each remote connection gets its own evaluator subprocess on the far end, so
`--remote builder-a:7357 x86_64-linux 4` means four worker connections to that
endpoint. With `--workers 0` and at least one remote, the coordinator can run no
local workers at all. At that point your local process is almost pure scheduler:
it owns the queue and graph, while the machines that can actually evaluate the
interesting systems do the forcing. On this note, however, system routing has a
subtle limitation: **a derivation's `system` is not known until the attribute
has been evaluated**. Evix therefore cannot always know, before evaluation,
which machine is the perfect one for a path. Remotes declare the systems they
own, and the coordinator checks returned derivations against the pool. If some
local, catch-all, or owning remote accepts that system, the event is valid. If
no worker in the pool accepts it, evaluation fails by name with a fatal error
instead of quietly losing the derivation. That is less magical than perfect
pre-routing and much better than lying to ourselves or making a best-effort
guess.

There is also a store-directory handshake. A remote whose Nix store directory
does not match the coordinator's is rejected, because `.drv` and output paths
are only meaningful to the consumer if they point into the same kind of store.
This is, well, not remote building. Obviously. Evix is not copying build
products around. It is evaluating and reporting derivations. If you want remote
build output transfer, that belongs to Nix's builder model or to a CI system
above `evix`, not to the evaluator pretending it also wants to be a builder when
it grows up. Quite frankly, this is the part of Evix I like most, because it is
not grand. It does not say "distributed systems" and then demand a control
plane, a service mesh, and worse... YAML. It says the unit of work is already
serializable, the event is already serializable, and a worker was already
disposable. Put a socket between them. Make the protocol explicit. Refuse
remotes that cannot mean the same store paths. Move on.

## Talking To Nix Without Bespoke Bash

Earlier in this post I mentioned using Nix (and friends) in CI. If you don't
remember this, it's fine---I'm aware I've been yapping for too long. Long story
short, this entire endeavour---as expected from all the context and pain
surrounding GHA---was done using Bash. Which is to say that it's typically not
too easy to perform Nix evaluations without calling `nix eval` or the C++ APIs.
This is where I want to mention the other, "quiet" part of Evix. As mentioned
earlier, Evix talks to Nix through the C API. This was not done for aesthetic
purity, although I do enjoy not parsing human-facing text (or using C++) like an
animal. It was done because an embedding library needs typed boundaries.

An input is one of three things:

1. a flake reference,
2. a Nix file, or
3. an inline expression.

[before workers start]: https://github.com/manic-systems/evix/blob/v2.0.0/crates/evix/src/async_master.rs#L154-L168

Auto-call arguments can be expressions or strings. Flake inputs can be
overridden while locking. Nix options can be passed through to the worker
environment before the worker opens the store or builds its eval state. Flake
locking is handled [before workers start], and the locked graph is imported
inside workers so multi-worker evaluation is not each process inventing its own
answer to what the flake meant at that moment. Local path flakes are checked
against their `flake.lock`; non-local refs are locked in memory, so a moving
branch can still change between runs, because reality remains rude.

The output is typed first and JSON later. The Rust enum has variants for
derivations, attrsets and errors. The CLI flattens those into NDJSON because
NDJSON is useful and boring, two properties I respect deeply in formats. With
`--meta`, Evix tries to convert `meta` into freeform JSON and drops nested
fields that cannot be forced or represented. With `--show-input-drvs`, it reads
input derivations from the `.drv` file. Aggregate jobs with `constituents` carry
those too. None of this needs a regex (plural: regrets).

That is also why the project is not really about the CLI. The CLI is convenient,
and I use it, but the library is the point. A Rust service can open a `Session`,
drain the stream, query the warm graph, compute a diff, or run a watcher without
shelling out and reconstructing structure from text. If the service is a web
backend, Evix can live as a native sidecar or daemon behind whatever HTTP or
WebSocket API you actually want. If you want browser WASM, bad news: the current
backend is native by design. It links libnix, opens a Nix store, uses Unix
subprocesses, and speaks Unix sockets and TCP. An in-browser evaluator would
need a different backend, probably one we control entirely. Sad, I know. Alas,
that's what we have. However, it's not the end.

### What Evix Solves

The problem Evix solves is not "Nix evaluation exists." The problem is that
serious tools around Nix need evaluation to become a reusable service boundary,
and not a ceremony performed by a subprocess every time. For CI specifically,
the useful object is a graph that can be diffed between commits. For your fleet
of NixOS configurations, it is a graph that can be filtered by system, prefix,
name or `.drv` path. For a watch command, it is a previous graph and a new graph
with errors attached to the comparison instead of hidden in a terminal
scrollback. For distributed evaluation, it is a queue of independent attribute
paths that local and remote workers can pull from without changing what the
final graph means. For an embedding application, it is a typed API that does not
ask the caller to summon a shell and interpret stdout as ontology. Thus, I've
built Evix. Circus needs to evaluate jobsets often, keep them around, ask what
changed, and eventually hand builds to the right place. I do not want that CI to
spend its life recomputing the same graph because the previous process threw
away the one thing I cared about. I do not want an `aarch64` board to be
represented by an `x86_64` laptop. I do not want one broken package to make the
rest of the job graph unknowable. I do not want the evaluator and the builder to
become one swollen process just because both words appear near each other in a
README. Yada yada. My point is that Evix draws the line where I needed it.
Evaluation discovers derivations. Building is somebody else's problem, usually a
job for Nix itself or [Circus]. Building is stateful, resource-hungry,
cache-sensitive, failure-prone in completely different ways, and full of policy.
Evaluation is already enough of a problem, and I have 99 problems. Evaluation is
99 of them.

### Where It Stops

Evix is rather young, and there are real ceilings. If you end up trying Evix and
get rather disappointed, I ask that you attribute that to its lack of maturity.
I've recently released
[2.0.0](https://github.com/manic-systems/evix/tree/v2.0.0) to revise its model
in its entirety, and it was a much larger refactor than I feel I was equipped to
deal with. Still, it turned out quite well and Circus' own CI test suite is now
green across the board. That said, I'd be remiss if I didn't mention the issues.
For one, a worker can still die inside one awful force. Remote workers need
compatible stores and trusted networking. The shared token authenticates the
connection, but it doesn't encrypt it. Expose the TCP service over a tunnel or
VPN, not to the entire internet like you are trying to speedrun regret. System
routing is also rather constrained by the fact that the system is discovered
_after_ evaluation---rather unsurprisingly. The daemon keeps warm sessions, but
it is not a distributed database and should not be asked to cosplay as one.
THOUGH, it may be possible in the future. Last but not least, remember that the
C API is stable enough to build on, but Nix is still Nix, with all the fun that
implies and several other kinds of fun it invents at runtime.

There are also things Evix _intentionally_ does not do. One big example is
building. I've considered giving it a component like `evix build`, but compared
to the surface of evaluation, building is truly a different kind of monster. To
let Evix also do building, I would be required to solve _several_ problems that
are not even remotely addressed in flakes, and I do not have the patience for
that can of worms yet---no, I'm not a patient man.

It does not solve binary cache policy. It does not make remote flakes locally
watchable when there is no local path to subscribe to. It does not turn a Nix
graph into a web frontend by itself. It will tell you what derivations exist,
what paths they would produce, what inputs they mention if you ask, and how a
later evaluation differs from an earlier one. That is the promise. A narrow
promise, but a useful one. I do not expect Evix to be _groundbreaking_, but I
expect it to be useful. It's got a lot of potential, and thus, my dear reader, I
invite you to harness it. Come talk to me, let me know what you need even.

## Closing Thoughts

So, that is Evix as it stands today. It's certainly been through a lot of
iterations over what I can probably only describe as _ages_ before I decided to
sit down and port my low-effort Python/Bash/C++ bullshit to proper Rust. It is
not a one-shot evaluator (anymore) with a nicer coat of paint, but a
session-oriented evaluation engine with a proper CLI attached. The combination
changes the question from "how do I print the jobs again?" to "what do I want to
ask the graph I already have?" If you're _building with_ Evix, it gives you a
very nice toolkit to answer your questions in mere seconds. That's about it for
what my "trick" is. I want to go ahead, get a _bit_ philosophical, and say that
a tool is partly defined by what it lets you remember. The old shape made
evaluation an _event_. Evix, however, tries to make it an _object_: scheduled,
isolated, queryable, diffable, and capable of crossing machine boundaries
without pretending those boundaries are not there.

If a one-shot list piped into `jq` is all you need, or rather, insist is all you
need, then you do not need any of this. But by all means, use the simpler thing
and enjoy the rare luxury of not needing my problems. I needed evaluation to
stay alive inside a program, with typed values instead of a byte stream, and
with enough scheduling machinery that the work could survive large graphs, leaky
workers and machines that are not the one under my hands. That is a narrow need,
and it is mine.

Evix is [on GitHub][Evix] if that sounds like your problem too. Cheers.
