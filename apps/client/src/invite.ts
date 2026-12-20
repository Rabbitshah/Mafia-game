/** A room code is 6 letters or digits. Anything else in ?room= is thrown away. */
const CODE_RE = /^[A-Z0-9]{6}$/;

let taken: string | null | undefined;

/**
 * Read the ?room= invite code once, then remove it from the address bar so it cannot be
 * bookmarked, shared by accident or replayed. The code only pre-fills the form: it never joins by itself.
 */
export function takeInviteCode(): string {
  if (taken === undefined) {
    let code = '';
    try {
      const raw = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() ?? '';
      code = CODE_RE.test(raw) ? raw : '';
      if (location.search) history.replaceState(null, '', location.pathname);
    } catch {
      /* no URL access: leave the box empty */
    }
    taken = code || null;
  }
  return taken ?? '';
}
