import type { IconType } from 'svelte-icons-pack';

export interface Project {
	id: string;
	title_id: string;
	title_en: string;
	description_id: string;
	description_en: string;
	content?: string;
	slug?: string;
	thumbnailUrl?: string;
	imagesUrl?: string[];
	repoUrl?: string;
	demoUrl?: string;
	published?: boolean;
	tags?: Tag[] | SerializedTag[]; // Support both formats
	pinned?: boolean;
	createdAt?: Date;
	updatedAt?: Date;
}

export interface Contact {
	id: string;
	name: string;
	email: string;
	message: string;
	company?: string;
	budget?: string;
	status?: 'new' | 'in-review' | 'replied' | 'closed';
	notes?: string;
	logs?: ContactLog[]; // New field for activity logs
	tags?: string[]; // New field for tags
	createdAt?: Date;
}

export interface ContactLog {
	id: string;
	type: 'status_change' | 'note_added' | 'tag_added' | 'tag_removed' | 'system';
	title: string;
	description?: string;
	createdAt: Date;
	author?: string;
}

export interface Tag {
	name: string;
	icon: IconType;
	color: string;
	url: string;
}

export interface SerializedTag {
	name: string;
	iconName?: string;
	color: string;
	url: string;
}

export interface SocialLink {
	label: string;
	href: string;
	iconName?: string;
	icon?: IconType;
	color: string;
	svg?: string;
	[key: string]: unknown;
}

export interface Socials {
	links: SocialLink[];
	updatedAt?: Date;
}

export interface TechStackItem {
	name: string;
	color: string;
	icon: string | null;
	url?: string;
}

export interface TechStackCategory {
	category: string;
	description: string;
	items: TechStackItem[];
}

export interface JourneyItem {
	title: string;
	description: string;
	year: string;
	[key: string]: unknown;
}

export interface BlogPost {
	id?: string;
	slug: string;
	locale: string;
	title: string;
	description: string;
	date: string;
	published: boolean;
	content: string;
	thumbnailUrl?: string;
	tags?: string[];
	readingTime?: number;
	updatedAt?: Date;
}

export interface DynamicIcon {
	id: string; // The identifier / iconName
	svg: string; // Raw path data or SVG string
	viewBox?: string; // Default "0 0 24 24"
}

/**
 * A note a visitor left on the Jejak map. `lon`/`lat` is the point the visitor
 * chose by clicking the map — never their own location, which is not recorded.
 */
export interface Footprint {
	id: string;
	/** the note itself, already censored */
	message: string;
	lon: number;
	lat: number;
	/** ISO timestamp */
	createdAt: string;
}

/** A main road of the Jejak area, from OpenStreetMap (see /api/jejak/roads). */
export type JejakRoadKind = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary';
/** A building of the Jejak map: height and base height (m), and its footprint ring of [lon, lat]. */
export interface JejakBuilding {
	h: number;
	m?: number;
	g: [number, number][];
}

/** A railway line of the Jejak area (OpenStreetMap). */
export interface JejakRail {
	/** light_rail (LRT), rail (KRL commuter line) */
	k: 'light_rail' | 'rail';
	/** on a viaduct (bridge or raised layer) */
	el: boolean;
	/** [lon, lat] points */
	g: [number, number][];
}

/** Green spaces and railways around Setiabudi, for the Jejak map's 3D street life. */
export interface JejakFeatures {
	/** outer rings of parks, gardens, grass and cemeteries */
	parks: [number, number][][];
	rails: JejakRail[];
}

export interface JejakRoad {
	k: JejakRoadKind;
	/** a slip road or ramp (OSM *_link) */
	link: boolean;
	/** one-way (one carriageway of a divided road, or a roundabout) */
	o: boolean;
	/** number of lanes, when mapped */
	l?: number;
	/** [lon, lat] points */
	g: [number, number][];
}
