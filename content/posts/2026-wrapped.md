---
title: "2026 Wrapped & 2027 Wishlist"
description: "A short-lived career in agriculture, a few more Nix projects and the things I wish I'd made time for"
date: 2026-12-27
keywords: ["thoughts", "programming"]
---

Howdy, all!

I was going to start this post by making fun of people who feel the need to
publish a "wrapped" at the end of every year. There are, for some reason, more
of them than last year. But having gone back to read [last year's post] in
preparation for this one, I see that I've already done that. I also see that
I've gone to great lengths to explain to you why I was writing a blog post on my
own blog. Rest assured that I've since gotten over whatever embarrassment I may
have felt at the time, and will be boring you with the details of my year
without so much as an apology this time around. Promise.

[last year's post]: /posts/2025-wrapped

I've also made the mistake of putting in writing a few things that I intended to
do in 2026, which is a terribly stupid thing to do on a website that keeps a
history of your edits. Fortunately for me, one of those things was talking shit
about Go, so we're off to a pretty good start.

For those of you who haven't been keeping up with the blog, I've moved to a
farm. For those of you who _have_ been keeping up with the blog, yes, I know.
We'll get to that in a bit.

## Project News

[nix-bindings]: https://github.com/notashelf/nix-bindings
[Evix]: https://github.com/manic-systems/evix
[Circus]: https://github.com/manic-systems/circus
[Manic Systems]: https://github.com/manic-systems
[ncro]: https://github.com/manic-systems/ncro

I'd like to bring to your attention the following bit from last year's post,
where I was talking about my Rust bindings for the Nix C API:

> I don't have a worthwhile use for this project yet, but perhaps you do.

Well, did you find one? Because I did, and if yours is any good, I'd be more
than happy to trade.

You see, a little further down in the same post I wished for, among other
things, a CI that wasn't as ugly as Hydra. Now, I don't know about you, but when
I say "I wish we had X," there is usually an implicit "I wish _someone else_
would sit down and write X" in there. Apparently I needed to be a little more
specific because I've spent a good chunk of this year working on [Circus], our
Nix CI over at [Manic Systems].

One of the many things you need to do when writing a CI for Nix is, much to my
dismay, evaluate Nix. Suppose I've evaluated your flake, gone through the
trouble of figuring out what it is that you'd like me to build and handed it off
to a builder. You've pushed another commit. I'd like to know what changed. Now
it would be _really_ handy if I still had the results of the evaluation I did
all of five seconds ago, wouldn't it? Preferably in a form that I can work with
from Rust, as opposed to a very long string that I have to deserialize into
something resembling what Nix had in memory shortly before I asked it to print
the damn thing and exit.

Long story short, [nix-bindings] has found itself a consumer in [Evix], a Nix
evaluation engine that I've written _mainly_ for Circus. It's designed as a
library---feel free to embed it in your Rust projects! There's lots you can do
with it.

[written at length]: /posts/evix
[write a blog post]: /posts/nix-cache-proxy

What's that, you want some explanation? Okay. Well, you can start an evaluation,
receive derivations as they're evaluated, keep the session around to query it,
watch your local inputs for changes and get a diff the next time around. There
is also a CLI if you'd like to give it a spin without having to write Rust,
although I don't see why you'd pass up an opportunity to write Rust. I've
[written at length] about the hows and whys of Evix, so I'll spare you the
details of how many processes it takes to evaluate a Nix expression. We're at
v3.1.1 as I write this post, which should give you a rough idea of how well I
knew what I wanted out of the library when I started working on it.

On the other end of things, once we've figured out what to build, it'd be nice
if we didn't have to build it. I've had a growing number of binary caches in my
Nix configuration for a while now, and it bothers me immensely that a cache
halfway across the globe gets to take its sweet time telling me it doesn't have
something that I could've gotten from a machine in the other room. So I've
written [ncro], a proxy that sits between Nix and your binary caches and figures
out where to ask for what. My favourite thing about ncro is that I've had to
[write a blog post] explaining why I would want to do this instead of simply
rearranging a list. My second favourite thing about ncro is that I no longer
have to rearrange the list.

[nh]: https://github.com/nix-community/nh
[4.4.0]: https://github.com/nix-community/nh/releases/tag/v4.4.0
[4.5]: https://github.com/nix-community/nh/releases/tag/v4.5.0
[nvf]: https://github.com/notashelf/nvf
[26.07]: https://github.com/notashelf/nvf/releases/tag/v26.07
[ndg]: https://github.com/feel-co/ndg
[Hjem]: https://github.com/feel-co/hjem

Moving on to projects that you may actually be familiar with, we've had three
minor releases of [nh] this year, 4.3 through 4.5, alongside the usual barrage
of patch releases. If you're interested in the details, I recommend having a
look at the changelog for [4.5] in particular. I'd also like to take this
opportunity to thank faukah for all the work he's put into nh this year, and
everyone who's taken the time to report an issue and then stuck around long
enough to help us figure out what the hell their machine is doing. The latter
part is _very_ important.

Those of you who were around for the year-long wait for [nvf] v0.8 will be happy
to know that you will no longer have to wait for v0.9. We've switched to
calendar versioning. Enjoy [26.07]! 26.12 is right around the corner as well :)

Incidentally, the little side quest that I blamed for the better part of the
wait for v0.8, [ndg], is now at v2.10.2 and knows how to render your module
options in HTML, man pages and PDFs. More importantly, it now agrees with itself
on what a module option is across all three of those formats.

I also made the rather bold claim last year that [Hjem] was nearing
"completion." In my defense, I did put that in quotes. We've since done quite a
bit of work on Hjem standalone, including package management and making sure
that the files you've linked into your home directory are still there after a
garbage collection. A quality that I, for one, greatly appreciate in a file
manager. On the NixOS side of things, we've also gotten support for D-Bus
packages and a way to override packaged systemd user units without having to
reproduce the contents of the unit yourself.

[Watt]: https://github.com/notashelf/watt
[Microfetch]: https://github.com/notashelf/microfetch
[tuigreet]: https://github.com/tuigreet/tuigreet
[Stash]: https://github.com/notashelf/stash
[MicrOS]: https://github.com/snugnug/micros

A few more things before I run out of opportunities to shill my own software:

- [Watt], which I'd apparently deemed worthy of a grand total of three words in
  parentheses last year, is on its third release candidate for 2.0.0. A lot of
  work has gone into making sure that when Watt writes a value, the hardware
  actually accepts it, that we can restore the settings we've changed and that
  one misbehaving device doesn't ruin the fun for everyone else. You can also
  manage Watt over D-Bus with polkit authorization. If you use Watt, I'd really
  appreciate some testing on hardware that I don't own, which is, conveniently
  enough, almost all of it.
- [Microfetch] reached 1.0 in April and 1.2.3 in October. I think it's funny
  that of all the things I've written, the one that prints a little NixOS logo
  in your terminal has had a more sensible release schedule than my editor.
- I've kept my promise to maintain [tuigreet]. My fork was
  [merged back upstream](https://github.com/tuigreet/tuigreet/pull/211), and
  we're now at 0.11.2 and preparing for 0.12.0. [Stash] has received a handful
  of updates throughout the year as well.
- [MicrOS] has gotten considerably less attention from me than I had hoped to
  give it. I could tell you that I plan to work on it more in 2027, but I've
  recently been made aware of the dangers of doing that.

## Blog Updates

[guide to cross-compiling Dioxus for Windows]: /posts/cross-compiling-dioxus
[Go is a terrible language]: /posts/go-sucks
[The Tool and the Tedium]: /posts/tool-and-tedium
[Taste Is All That's Left]: /posts/taste-is-all-thats-left
[The Golden Age of Software Is a Little Embarrassing]: /posts/the-golden-age-of-software

Counting this one, I've managed to squeeze in ten whole posts this year. I'm
quite happy with the variety this time around. We've got a
[guide to cross-compiling Dioxus for Windows], two posts on the intricacies of
Nix, two on agriculture and one in which I explain to you why
[Go is a terrible language]. Something for everyone, really.

One that I'd like to draw your attention to is [The Tool and the Tedium]. I've
spent a good portion of my life doing maths, once for the hell of it and
nowadays mostly because I'd like the various bits of a sail to fit together once
I've cut them out of a (considerably more expensive) piece of cloth. I've found
it a little difficult to come to terms with the fact that I no longer enjoy
doing something that I used to be quite fond of, especially given how much of it
I still do. It was nice to put that into words. What's nicer is that as soon as
I wrote that post, a few ideas popped into my head for turning my passion for
maths into projects that will help with my business---which is still going, yes.
Bad news for the farm enjoyers!

[Taste Is All That's Left] made its way to Hacker News and I've had the rather
peculiar experience of being told, in great detail, how to tell that a piece of
writing was generated by an LLM, using a piece of writing that I had written
myself as an example. Some of you were kind enough to point out _why_ it read
that way to you, and I've appended a little post-mortem to the article for those
interested. As for the rest of you, I regret to inform you that I've been
abusing the em dash for quite a bit longer than ChatGPT has been around.

I ended September with [The Golden Age of Software Is a Little Embarrassing], in
which I tried to give a slightly more charitable account of what you can do with
an LLM if you happen to know what you're doing yourself. I promised at the end
of that post that I'd shut up about AI for a while, so I'll keep this brief.

## Other Stuff

[Moving to a Farm]: /posts/farm
[a week later]: /posts/not-farming
[The Curse of Knowing How]: /posts/curse-of-knowing

Right, the farm.

On the 27th of June, I published a post titled [Moving to a Farm] in which I
entertained the idea of leaving software behind, packed my things and moved to a
farm. I followed it up [a week later] to let you know that I would, in fact,
continue to maintain software. While looking through the release dates for nh
for this post, I noticed that we released [4.4.0] on the 4th of July. I checked
what I was doing that day and apparently I was adding support for `NH_SUDOOPTS`.

I could've sworn I took some time off.

It's quite easy to make fun of this in retrospect, and I've gotten a fair bit of
mileage out of it myself, but I would hate for someone who's read the first post
to think that I was joking at the time. I was quite unwell and had been for a
while. Towards the end of last year I mentioned, almost in passing, that I was
burnt out. In the six months that followed I had plenty of time to think about
what I wanted to do with the rest of my life and very little success coming up
with an answer. I did, however, have a pretty good idea of what I _didn't_ want
to do and the means to get away from it for a while. So I did.

Do you remember [The Curse of Knowing How]? I do, fondly in fact, as one of my
favourite pieces. I've spent quite a bit of time since writing that post talking
to people who suffer from a similar affliction, and somehow it hadn't occurred
to me that I'd be taking it with me to the farm. I remember sitting in the
kitchen one evening, wanting to listen to the sounds coming from outside and
thinking about the logistics of running a farm. I'd quite liked the idea of
sitting in that kitchen. In fact, being able to sit in that kitchen and listen
to the sounds coming from outside was a good chunk of the appeal of moving there
in the first place. At some point between getting there and sitting down, I'd
given myself a job.

I've decided to keep the farm as a place to spend my weekends and to continue
working. I've also started dropping projects that I had no good reason to
maintain and moved some of my work over to my private Git server. There's a
particularly annoying bit of mental gymnastics involved in deciding that you no
longer want to maintain something, opening up the issue tracker to let people
know and going, "Oh, I know how to fix that one." I suspect a few of you know
_exactly_ what I'm talking about. I also suspect a portion of you find this...
annoying, to say the least.

## 2027 Wishlist

I've had another look at last year's wishlist and, barring the unfortunate
business with Hydra, I'm quite comfortable carrying most of it over to 2027. I'd
still like my software to be small, fast and correct. I'd still like for people
to take their privacy a little more seriously and I would _really_ like for the
people in charge of regulating private communications to get it through their
thick skulls that they're also in the business of regulating _their own_ private
communications. Presumably some of you have things to say to one another that
you wouldn't want me to read. The feeling is mutual.

There is one thing I'd like to add to the bit about tooling that doesn't hate
maintainers. I'd like for it to be a little easier to _stop_ maintaining things.

When ViperML handed nh over to me, he considered it complete as per his original
vision for the project. I had a few more things that I wanted out of nh. I was
already familiar with the codebase and here we are a year and several releases
later. That's a pretty good outcome for everyone involved. What bothers me a
little is that had I been perfectly happy with nh as it was, and had nobody else
stepped up to take over, we'd be calling the very same piece of software
"abandonware" and some poor sod would be on Reddit asking if it's still safe to
use it to rebuild their system.

And you know what? Given how often things break in our little corner of the
internet, I can't even fault the poor sod for asking.

I'd like to be able to finish a program. _Any_ program. I'd like to write a
little utility that does one thing particularly well, put it somewhere for you
to download and come back to it in five years when I have thought of a second
thing. I'd like for you to be able to build it in the meantime. I don't think
I've quite appreciated how much work I'm asking of the people maintaining the
things I build _my_ software with in order for me to be able to do that. If
you've been on the receiving end of one of my complaints about backwards
compatibility, well, now you know why. Chances are you'll be hearing from me
again.

As for myself, I'd like to spend a little more time on the water. I think I'll
spare myself the embarrassment of putting a number on how often I'd like to go
sailing next year. I will, however, be making a distinction between time spent
sailing and time spent at my desk trying to fit bits of a sail into a rectangle.

## Closing Thoughts

I think I've spent a little too much of this post talking about how I'd like to
do less of something that I've just spent the better part of the same post
asking you to try out, file bug reports for and preferably contribute to. I do
enjoy working on those things, my dear reader. I especially enjoy it when one of
you comes along with a use for something I've written that I couldn't have
possibly thought of myself. Even if it means I now have to support it.

To those of you who've taken some work off my hands this year, knowingly or
otherwise, thank you. I hope I've had the opportunity to return the favour to at
least a few of you.

Last year I told you that 2026 would probably be survivable. I'm happy to report
that I was correct and, having established a pretty good track record with those
predictions, I'm willing to give 2027 the benefit of the doubt.

Have a nice one, my dear reader, and see you next year. If you happen to know
anything about irrigation, perhaps a little sooner.

Oh, and I promise to rest for a year ;)

Cheers.
