// THE LANDING (design/designs/canonical/screens/Landing.jsx and
// LandingWide.jsx, both `LandingPage` in _shared.jsx; behavior/Landing.md):
// the web's root for a signed-out visitor. Who CoGra is, the doors, and the
// two ways onto a phone. The words are the board's, verbatim.
//
// IT LOADS NOTHING FROM ANOTHER HOST AND COUNTS NOTHING ABOUT ITS VISITORS
// (Landing.md; the Privacy Policy's promise). Every drawing is inline, the QR
// code is computed here, the font is the root layout's own, and no script,
// tag, beacon or request belongs on this page. `landing-private.test.tsx`
// holds it to that.
//
// THE DEVICE ONLY REORDERS AND HIDES, and only below 900px. The server reads
// the device and cannot read the width, so the markup carries every way and
// the `wide:` classes undo the phone's hiding: a wide window is the same page
// for every visitor.

import "./landing.css";

import Link from "next/link";
import type { ReactNode } from "react";
import { encode } from "uqr";

import { APK_HREF, APK_LINE } from "@/lib/ui/apk-download";
import { BUTTON_CLASS, buttonClassName } from "@/lib/ui/button";
import { part, testAttributes, type DataNode } from "@/lib/ui/data-node";
import { Icon } from "@/lib/ui/icons";
import { WalkDrawing } from "@/lib/ui/walk-drawing";
import { Wordmark } from "@/lib/ui/wordmark";

import type { LandingDevice } from "./device";
import { LandingDoors } from "./landing-doors";

const NODE: DataNode = { path: "landing" };
const INSTALL = part(NODE, "install");
const IOS = part(INSTALL, "ios");
const ANDROID = part(INSTALL, "android");
const FOOT = part(NODE, "foot");

/** The address the QR code carries, and nothing else (Landing.md). */
export const QR_ADDRESS = "https://cogra.me";
/** The board's square, in px. */
const QR_BOX = 120;
/** Each module four whole pixels, so none is blurred: thirty across, which leaves the quiet zone 4.5. */
const QR_SPAN = QR_BOX / 4;
/** The light margin a reader needs round the symbol, in modules (ISO/IEC 18004:2015, §9.1). */
const QR_QUIET_ZONE = 4;
// Encoded where this file runs, on the server, so no encoder reaches the browser.
const QR = encode(QR_ADDRESS, { ecc: "L", border: 0 });
const QR_MARGIN = (QR_SPAN - QR.size) / 2;
if (QR_MARGIN < QR_QUIET_ZONE) throw new Error("the landing's QR code has lost its quiet zone");
const QR_PATH = QR.data
  .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])))
  .join("");

/** The four intro cards after the first (`LANDING_INTRO`). */
export const LANDING_INTRO: readonly (readonly [heading: string, body: string])[] = [
  [
    "Your opinions have a shape",
    "Give one with the pad: how much you are for it, and how much of it you want reaching you.",
  ],
  [
    "Everything here is public",
    "Your profile, posts, comments, opinions\u00a0— and chats. Anything on CoGra can be read, and cited, by anyone, with or without an account.",
  ],
  [
    "Nothing is lost",
    "Posts and comments keep every layer they were built from. Pictures added, words changed\u00a0— the whole history stays readable.",
  ],
  [
    "Someone brings you in",
    "Somebody already here vouches for you, and until they have, you are an applicant: you can read everything, and you can post and give opinions once you're in.",
  ],
];

const SMALL = "m-0 text-body-medium text-on-surface-variant";

/** A menu's own word inside a sentence. */
function Key({ children }: { children: ReactNode }) {
  return (
    <span className="text-on-surface" style={{ fontWeight: 600 }}>
      {children}
    </span>
  );
}

/** The ⋯ and ⋮ a step names: drawn icons, spoken `More`, never typed glyphs. */
function MenuIcon({ level = false }: { level?: boolean }) {
  return (
    <span
      role="img"
      aria-label="More"
      className={`inline-flex align-[-0.22em] text-on-surface ${level ? "rotate-90" : ""}`}
    >
      <Icon name="more_vert" size={16} />
    </span>
  );
}

/** One stop of the steps' trail: the dot, and the dotted walk to the next. */
function Step({ last = false, children }: { last?: boolean; children: ReactNode }) {
  return (
    <li className={`relative pl-[26px] text-body-medium text-on-surface ${last ? "" : "pb-2"}`}>
      <span aria-hidden="true" className="absolute left-[3px] top-[5px] size-2.5 rounded-full bg-primary-container" />
      {!last && (
        <svg aria-hidden="true" width="8" className="absolute left-1 top-5 h-[calc(100%-20px)] overflow-visible">
          <line x1="4" y1="0" x2="4" y2="100%" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="0 6" />
        </svg>
      )}
      {children}
    </li>
  );
}

function DeviceLabel({ device, node, children }: { device: LandingDevice; node: DataNode; children: string }) {
  return (
    <p
      className={`m-0 text-label-medium text-on-surface-variant ${device === "any" ? "" : "hidden wide:block"}`}
      {...testAttributes(node)}
    >
      {children}
    </p>
  );
}

function IosWay({ device }: { device: LandingDevice }) {
  return (
    <div
      className={`flex-col gap-2 wide:col-start-1 wide:row-start-2 ${device === "android" ? "hidden wide:flex" : "flex"}`}
      {...testAttributes(IOS)}
    >
      <DeviceLabel device={device} node={part(IOS, "label")}>
        iPhone
      </DeviceLabel>
      <ol className="m-0 list-none p-0" {...testAttributes(part(IOS, "steps"))}>
        <Step>
          In Safari, tap <MenuIcon level />, then <Key>Share</Key>.
        </Step>
        <Step>
          Scroll down and tap <Key>Add to Home Screen</Key>.
        </Step>
        <Step last>
          Turn on <Key>Open as Web App</Key>, then tap <Key>Add</Key>.
        </Step>
      </ol>
    </div>
  );
}

/** The download's pill on the ground colour, and on an iPhone one quiet line. */
const APK_PILL = "min-h-12 bg-surface px-4 py-2.5";
const APK_QUIET = "min-h-10 px-0 py-[9px] wide:min-h-12 wide:bg-surface wide:px-4 wide:py-2.5";

function AndroidWay({ device }: { device: LandingDevice }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 wide:col-start-2 wide:row-start-2" {...testAttributes(ANDROID)}>
      <DeviceLabel device={device} node={part(ANDROID, "label")}>
        Android
      </DeviceLabel>
      {/* A static file, so a plain anchor: it leaves the router. */}
      <a
        href={APK_HREF}
        download
        className={`${BUTTON_CLASS} box-border inline-flex min-w-16 max-w-full items-center justify-start gap-2 self-start rounded-full border border-solid border-transparent text-left text-label-large text-primary ${device === "iphone" ? APK_QUIET : APK_PILL}`}
        {...testAttributes(part(ANDROID, "apk"))}
      >
        {APK_LINE}
        <Icon name="arrow_outward" size={18} />
      </a>
      <p
        className={`${SMALL} ${device === "iphone" ? "hidden wide:block" : ""}`}
        {...testAttributes(part(ANDROID, "chrome"))}
      >
        Or in Chrome: tap <MenuIcon />, then <Key>Install and create shortcut</Key>, then <Key>Install</Key>.
      </p>
    </div>
  );
}

function Install({ device }: { device: LandingDevice }) {
  const ios = <IosWay key="ios" device={device} />;
  const android = <AndroidWay key="android" device={device} />;
  return (
    <section
      className="mt-6 flex flex-col gap-3 rounded-large bg-[var(--landing-ground)] p-4 wide:mt-8 wide:grid wide:max-w-[672px] wide:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] wide:items-start wide:gap-x-8 wide:gap-y-4 wide:p-6"
      {...testAttributes(INSTALL)}
    >
      <div className="flex items-start gap-6 wide:col-span-2 wide:row-start-1">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="m-0 text-title-medium text-on-surface" {...testAttributes(part(INSTALL, "title"))}>
            Add CoGra to your home screen
          </h2>
          <p
            className="m-0 hidden text-body-large text-on-surface-variant wide:block"
            {...testAttributes(part(INSTALL, "open"))}
          >
            Open cogra.me on your phone.
          </p>
        </div>
        {/* The sentence beside it says the address, so the picture is silent. */}
        <svg
          aria-hidden="true"
          focusable="false"
          width={QR_BOX}
          height={QR_BOX}
          viewBox={`${-QR_MARGIN} ${-QR_MARGIN} ${QR_SPAN} ${QR_SPAN}`}
          shapeRendering="crispEdges"
          className="hidden flex-none rounded-small bg-[var(--landing-qr-ground)] wide:block"
          {...testAttributes(part(INSTALL, "qr"))}
        >
          <path d={QR_PATH} fill="var(--landing-qr-ink)" />
        </svg>
      </div>
      {device === "iphone" ? [ios, android] : [android, ios]}
    </section>
  );
}

function IntroStop({ heading, body, last }: { heading: string; body: string; last: boolean }) {
  const walk = { stroke: "var(--primary)", strokeWidth: 3.5, strokeLinecap: "round", strokeDasharray: "0 10" } as const;
  return (
    <li className={`relative pl-10 wide:pb-0 wide:pl-0 wide:pt-10 ${last ? "" : "pb-10"}`}>
      <svg aria-hidden="true" width="24" className="absolute left-0 top-0 h-full overflow-visible wide:hidden">
        <circle cx="12" cy="14" r="7" fill="var(--primary-container)" />
        {!last && <line x1="12" y1="38" x2="12" y2="100%" {...walk} />}
      </svg>
      <svg
        aria-hidden="true"
        height="24"
        className={`absolute left-0 top-0 hidden overflow-visible wide:block ${last ? "w-6" : "w-[calc(100%+48px)]"}`}
      >
        <circle cx="12" cy="12" r="7" fill="var(--primary-container)" />
        {!last && <line x1="36" y1="12" x2="100%" y2="12" {...walk} />}
      </svg>
      <h2 className="m-0 text-title-large text-on-surface">{heading}</h2>
      <p className="m-0 mt-2 max-w-[544px] text-pretty text-body-large text-on-surface-variant">{body}</p>
    </li>
  );
}

export function Landing({ device }: { device: LandingDevice }) {
  return (
    <div className="cg-landing flex flex-none flex-col">
      {/* The first screen: a wide window's height, the words on the left and
          the walk beside them, in the board's 800 to 640. */}
      <header className="flex flex-col wide:grid wide:min-h-svh wide:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] wide:grid-rows-[auto_1fr]">
        <div className="px-[var(--landing-gutter)] pt-6 wide:col-start-1 wide:row-start-1 wide:pr-0 wide:pt-8">
          <Wordmark node={part(NODE, "wordmark")} />
        </div>
        {/* The box keeps the board's proportions; past the draft's 240px strip,
            or the window's own height, the drawing stands centred in it. */}
        <WalkDrawing
          className="aspect-[390/203] max-h-60 w-full flex-none wide:col-start-2 wide:row-span-2 wide:row-start-1 wide:aspect-[640/900] wide:max-h-svh wide:self-start"
          node={part(NODE, "walk")}
        />
        <div className="px-6 pb-10 pt-2 wide:col-start-1 wide:row-start-2 wide:self-center wide:pb-[126px] wide:pl-[var(--landing-gutter)] wide:pr-8 wide:pt-12">
          <h1
            className="m-0 max-w-[11em] text-balance text-headline-large text-on-surface wide:max-w-[10.5em] wide:text-display-large"
            {...testAttributes(part(NODE, "title"))}
          >
            Your feed follows your own steps
          </h1>
          <p
            className="m-0 mt-2 max-w-[480px] text-pretty text-body-large text-on-surface-variant wide:mt-6"
            {...testAttributes(part(NODE, "lead"))}
          >
            CoGra is a place to read and write in public, where what reaches you is decided by the people and the things
            you have pointed at&nbsp;— never by a system guessing what will keep you here.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 wide:mt-10">
            {/* The page's one filled control, on the loud surface (Landing.md). */}
            <Link
              href="/login"
              className={buttonClassName({})}
              style={{ background: "var(--surface-loud)", color: "var(--on-surface-loud)" }}
              {...testAttributes(part(NODE, "signInDoor"))}
            >
              Sign in
            </Link>
            <Link
              href="/join"
              className={buttonClassName({ variant: "outline" })}
              {...testAttributes(part(NODE, "invite"))}
            >
              Enter your invite
            </Link>
          </div>
          <div className="mt-2">
            <Link
              href="/feed"
              className={buttonClassName({ variant: "text" })}
              style={{ padding: "9px 12px", marginLeft: -12 }}
              {...testAttributes(part(NODE, "browse"))}
            >
              Just looking? Browse the feed →
            </Link>
          </div>
          <Install device={device} />
        </div>
      </header>
      <main className="px-[var(--landing-gutter)] py-12 wide:pb-24" {...testAttributes(part(NODE, "intro"))}>
        <ol className="m-0 grid list-none p-0 wide:grid-cols-4 wide:gap-x-12">
          {LANDING_INTRO.map(([heading, body], i) => (
            <IntroStop key={heading} heading={heading} body={body} last={i === LANDING_INTRO.length - 1} />
          ))}
        </ol>
      </main>
      <footer
        className="mx-[var(--landing-gutter)] flex flex-col items-start gap-2 border-0 border-t border-solid border-outline-variant pb-10 pt-6 wide:flex-row wide:items-center wide:gap-8"
        {...testAttributes(FOOT)}
      >
        <p className={`${SMALL} py-3 wide:mr-auto`} {...testAttributes(part(FOOT, "inviteOnly"))}>
          CoGra is invite-only.
        </p>
        <Link
          href="/about"
          className={`${buttonClassName({ variant: "text" })} -ml-3 wide:ml-0`}
          style={{ padding: "9px 12px" }}
          {...testAttributes(part(FOOT, "about"))}
        >
          About CoGra
        </Link>
        <LandingDoors node={part(FOOT, "legal")} />
      </footer>
    </div>
  );
}
