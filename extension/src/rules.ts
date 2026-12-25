// The one place for what's hidden and what's never sent to Google. Everything here is pure:
// a setting change re-applies everywhere at once, without a request.

import { CUTS, FILTER_VERSION, junk, KINDS, settled, type Kind, type Odds, type Place, type Post } from "./filter";
import { DEFAULTS, type Checked, type Settings } from "./store";
import { inScope, placeOf, type Viewer } from "./x";

export interface Reader {
  settings: Settings;
  letThrough: { has(id: string): boolean };
  viewer: Viewer;
}

const exemptHandle = (handle: string, r: Reader) => {
  const h = handle.toLowerCase();
  return h === r.viewer.handle?.toLowerCase() || r.settings.trusted.includes(h);
};

/**
 * Never judged, sent or hidden: the reader's own posts, authors they follow and reposts by them,
 * "Always show" authors, posts they let through, and everything while filtering is off.
 */
export function exempt(post: Post, r: Reader): boolean {
  return (
    !r.settings.enabled ||
    (!!r.viewer.id && post.author.id === r.viewer.id) ||
    exemptHandle(post.author.handle, r) ||
    post.author.youFollow ||
    !!post.repostedBy?.youFollow ||
    r.letThrough.has(post.id)
  );
}

export const anyGroupOn = (s: Settings) => Object.values(s.groups).some(Boolean);

/** Sure things are hidden without asking: ads and betting brands' own accounts. */
export function sureOdds(post: Post): { kind: Kind; odds: Odds } | undefined {
  const kind = settled(post);
  return kind && { kind, odds: { [kind]: 1 } };
}

/**
 * Whether Google may be asked about a post drawn at `path`. `answered` means an answer is already
 * known for all the context the post has now, so no setting change ever asks again.
 */
export function mayAsk(post: Post, r: Reader, path: string, answered: boolean): boolean {
  return !answered && anyGroupOn(r.settings) && inScope(path, post.id) && !exempt(post, r) && !settled(post);
}

/** `kind` is the likeliest kind among the groups that are on. `possibly`: hidden only because the setting is Strict. */
export function verdict(odds: Odds, s: Settings, place: Place) {
  const { p, kind } = junk(odds, (k) => s.groups[KINDS[k].group]);
  const hide = s.enabled && !!kind && p > CUTS[place][s.strictness];
  return { hide, kind, possibly: hide && p <= CUTS[place].balanced };
}

/**
 * The hide rule for a post drawn at `path`, given Google's answer if one is known. Nothing out of
 * scope or exempt is judged. Undefined means the post shows as X drew it. `sure` is set for a sure
 * thing, which needs no answer from Google.
 */
export function judge(post: Post, r: Reader, path: string, answer: Odds | undefined) {
  if (!inScope(path, post.id, post.promoted) || exempt(post, r)) return;
  const sure = sureOdds(post);
  const odds = sure?.odds ?? answer;
  const place = placeOf(path);
  return odds && { odds, sure: sure?.kind, place, verdict: verdict(odds, r.settings, place) };
}

/**
 * A cached answer still holds unless it was given to other wording, or the post has since gained
 * context it lacked: a quote, a parent or a note.
 */
export const covers = (a: { context: number; version: number } | undefined, context: number) =>
  !!a && a.version === FILTER_VERSION && (context & ~a.context) === 0;

/** An ad drawn without X's data for it, so known only by its author, is hidden as Sponsored. */
export const adHidden = (handle: string | undefined, r: Reader) =>
  r.settings.enabled && r.settings.groups.ads && !(handle && exemptHandle(handle, r));

/** Whether any settings would hide a checked post: turning groups on or raising strictness only ever hides more. */
export const hideable = (e: Checked) => verdict(e.odds, { ...DEFAULTS, strictness: "strict" }, e.place ?? "feed").hide;

/** A checked post shows in the popup's list, and counts on the badge, while it would be hidden now. */
export function listed(entry: Checked, settings: Settings, letThrough: { has(id: string): boolean }) {
  // Ads are no longer reported, but a list kept through an update from 0.9 has some.
  if (entry.sure === "sponsored" || letThrough.has(entry.id) || settings.trusted.includes(entry.handle.toLowerCase())) return;
  const v = verdict(entry.odds, settings, entry.place ?? "feed");
  return v.hide ? v : undefined;
}
