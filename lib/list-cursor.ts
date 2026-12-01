// The lit row of a dropdown list (SearchSelect, MultiSelect, CityPicker) and WHY it is lit. The list
// scrolls to its lit row only when the keyboard, a new query / filter or opening put the cursor there
// (`follow`). A row the pointer lights is already under the hand: scrolling to it slid the NEXT row
// under a pointer that had not moved, that row lit and scrolled in turn — parked on the list's bottom
// edge the pointer sent the whole list running to its end (owner video 01.12.2026: «когда водишь по
// низу списка то он проскакивает сильно вниз»; the rows' scroll margin did the same at the top edge).

export type ListCursor = { index: number; follow: boolean };

/** The keyboard, a new query or filter, opening: light the row AND bring it into view. Always a new
 *  cursor, so asking for the same row again re-checks that it is in view. */
export function cursorAt(index: number): ListCursor {
  return { index, follow: true };
}

/** The pointer lights the row it is on; the list stays where it is. The pointer staying on its own
 *  row returns the same cursor (no re-render). */
export function cursorUnderPointer(prev: ListCursor, index: number): ListCursor {
  return prev.index === index && !prev.follow ? prev : { index, follow: false };
}
