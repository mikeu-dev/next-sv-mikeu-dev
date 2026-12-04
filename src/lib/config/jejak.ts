/** Shared settings for the Jejak (map guestbook) page — used by client and server. */

/** Area visitors may place a note in: Purwakarta Regency and its edges. */
export const JEJAK_BOUNDS = { west: 107.2, east: 107.7, south: -6.85, north: -6.35 } as const;

export const JEJAK_MESSAGE_MAX = 280;
export const JEJAK_NAME_MAX = 40;

export const inJejakBounds = (lon: number, lat: number) =>
	lon >= JEJAK_BOUNDS.west &&
	lon <= JEJAK_BOUNDS.east &&
	lat >= JEJAK_BOUNDS.south &&
	lat <= JEJAK_BOUNDS.north;
