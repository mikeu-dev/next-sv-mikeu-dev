/** Shared settings for the Jejak (map guestbook) page — used by client and server. */

/** Area visitors may place a note in: Setiabudi (South Jakarta) and its edges. */
export const JEJAK_BOUNDS = { west: 106.808, east: 106.852, south: -6.242, north: -6.2 } as const;

export const JEJAK_MESSAGE_MAX = 280;

export const inJejakBounds = (lon: number, lat: number) =>
	lon >= JEJAK_BOUNDS.west &&
	lon <= JEJAK_BOUNDS.east &&
	lat >= JEJAK_BOUNDS.south &&
	lat <= JEJAK_BOUNDS.north;
