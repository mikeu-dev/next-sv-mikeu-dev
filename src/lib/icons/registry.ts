import {
	SiBootstrap,
	SiCodeigniter,
	SiCsharp,
	SiCss3,
	SiDocker,
	SiDotnet,
	SiFi,
	SiFirebase,
	SiGit,
	SiHtml5,
	SiJavascript,
	SiJquery,
	SiLaravel,
	SiLeaflet,
	SiLinux,
	SiMysql,
	SiNextdotjs,
	SiNodedotjs,
	SiOpenlayers,
	SiPhp,
	SiReact,
	SiSvelte,
	SiTailwindcss,
	SiTypescript,
	SiUnity,
	SiVite,
	SiInstagram,
	SiLinkedin,
	SiTwitter,
	SiFacebook,
	SiWhatsapp,
	SiTelegram,
	SiGithub,
	SiGmail,
	SiMaildotru,
	SiAlpinedotjs,
	SiCesium,
	SiDrizzle,
	SiLivewire,
	SiShadcnui,
	SiThreedotjs,
	SiVuedotjs,
	SiFlask,
	SiGooglegemini,
	SiJupyter,
	SiOpencv,
	SiPostgresql,
	SiPython,
	SiRedis,
	SiScikitlearn
} from 'svelte-icons-pack/si';
import { FiHash, FiGithub, FiExternalLink, FiGlobe } from 'svelte-icons-pack/fi';
import {
	BsArrowUpCircleFill,
	BsCalendar3,
	BsClock,
	BsArrowRight,
	BsHouseFill,
	BsChevronRight
} from 'svelte-icons-pack/bs';
import {
	LuGithub,
	LuExternalLink,
	LuClock,
	LuCalendar,
	LuArrowRight,
	LuHome,
	LuChevronRight,
	LuLinkedin,
	LuMail
} from 'svelte-icons-pack/lu';
import {
	FaSolidRocket,
	FaSolidStar,
	FaSolidCircleInfo,
	FaSolidCircleCheck,
	FaSolidTriangleExclamation
} from 'svelte-icons-pack/fa';
import { IoLogoIonic, IoLogoJavascript, IoLogoPython, IoLogoGithub } from 'svelte-icons-pack/io';
import { AiFillHome, AiFillSetting, AiFillMessage } from 'svelte-icons-pack/ai';
import type { IconType } from 'svelte-icons-pack';

/**
 * Neutral glyphs for tech tags that have no Simple Icons entry, so their tags
 * don't fall back to the crossed-box placeholder.
 */
// Turf.js: a polygon with its vertices — spatial analysis.
const SiTurf: IconType = {
	a: { role: 'img', viewBox: '0 0 24 24' },
	c: '<title>Turf.js</title><path fill-rule="evenodd" d="M12 2.5 20.5 7 18.6 17.6 10 21.5 3.5 15.4 5 6.2Zm-.2 2.3L6.8 7.4 5.7 14.6 10.4 19l6.5-3 1.4-7.9Z"/><circle cx="12" cy="2.9" r="2.1"/><circle cx="20.1" cy="7.2" r="2.1"/><circle cx="18.3" cy="17.4" r="2.1"/><circle cx="10.1" cy="21" r="2.1"/><circle cx="3.9" cy="15.2" r="2.1"/><circle cx="5.3" cy="6.4" r="2.1"/>'
};
// Filament: stacked admin panels.
const SiFilament: IconType = {
	a: { role: 'img', viewBox: '0 0 24 24' },
	c: '<title>Filament</title><path d="M3 3.5A1.5 1.5 0 0 1 4.5 2h15A1.5 1.5 0 0 1 21 3.5v3A1.5 1.5 0 0 1 19.5 8h-15A1.5 1.5 0 0 1 3 6.5Zm0 7A1.5 1.5 0 0 1 4.5 9h9a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 13.5Zm0 7A1.5 1.5 0 0 1 4.5 16h5a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 9.5 22h-5A1.5 1.5 0 0 1 3 20.5Z"/>'
};

export const iconRegistry: Record<string, IconType> = {
	// Simple Icons (si)
	SiBootstrap,
	SiCodeigniter,
	SiCsharp,
	SiCss3,
	SiDocker,
	SiDotnet,
	SiFi,
	SiFirebase,
	SiGit,
	SiHtml5,
	SiJavascript,
	SiJquery,
	SiLaravel,
	SiLeaflet,
	SiLinux,
	SiMysql,
	SiNextdotjs,
	SiNodedotjs,
	SiOpenlayers,
	SiPhp,
	SiReact,
	SiSvelte,
	SiTailwindcss,
	SiTypescript,
	SiUnity,
	SiVite,
	SiWhatsapp,
	SiGithub,
	SiGmail,
	SiMaildotru,
	SiLinkedin,
	SiInstagram,
	SiAlpinedotjs,
	SiCesium,
	SiDrizzle,
	SiFilament,
	SiLivewire,
	SiShadcnui,
	SiThreedotjs,
	SiTurf,
	SiVuedotjs,
	SiFlask,
	SiGooglegemini,
	SiJupyter,
	SiOpencv,
	SiPostgresql,
	SiPython,
	SiRedis,
	SiScikitlearn,

	// Common Names / Aliases
	Instagram: SiInstagram,
	Linkedin: SiLinkedin,
	Twitter: SiTwitter,
	Facebook: SiFacebook,
	Whatsapp: SiWhatsapp,
	Telegram: SiTelegram,
	SiDefault: FiHash,

	// Feather Icons (fi)
	FiHash,
	FiGithub,
	FiExternalLink,
	FiGlobe,

	// Bootstrap Icons (bs)
	BsArrowUpCircleFill,
	BsCalendar3,
	BsClock,
	BsArrowRight,
	BsHouseFill,
	BsChevronRight,

	// Lucide Icons (lu) - Mapping common names for consistency
	LuGithub,
	LuExternalLink,
	LuClock,
	LuCalendar,
	LuArrowRight,
	LuHome,
	LuChevronRight,
	Github: LuGithub,
	ExternalLink: LuExternalLink,
	Clock: LuClock,
	Calendar: LuCalendar,
	ArrowRight: LuArrowRight,
	Home: LuHome,
	ChevronRight: LuChevronRight,
	LuLinkedin,
	LuMail,
	LinkedIn: LuLinkedin,
	Mail: LuMail,
	Email: SiMaildotru,
	Gmail: SiGmail,
	Git: SiGithub,
	GitHub: SiGithub,

	// FontAwesome (fa)
	FaSolidRocket,
	FaSolidStar,
	FaSolidCircleInfo,
	FaSolidCircleCheck,
	FaSolidTriangleExclamation,

	// Ionicons (io)
	IoLogoIonic,
	IoLogoJavascript,
	IoLogoPython,
	IoLogoGithub,

	// Ant Design (ai)
	AiFillHome,
	AiFillSetting,
	AiFillMessage,

	// Semantic Aliases / Common Names
	Python: IoLogoPython,
	Javascript: IoLogoJavascript,
	JS: IoLogoJavascript,
	TypeScript: SiTypescript,
	TS: SiTypescript,
	Svelte: SiSvelte,
	React: SiReact,
	Nextjs: SiNextdotjs,
	Tailwind: SiTailwindcss,
	Node: SiNodedotjs,
	Firebase: SiFirebase,
	Docker: SiDocker,
	MySQL: SiMysql,
	PHP: SiPhp,
	Laravel: SiLaravel,
	Bootstrap: SiBootstrap,

	// Fallback/Default
	default: FiHash
};

export function getIconByName(name: string): IconType {
	return iconRegistry[name] || iconRegistry.default;
}
