import {
    SiReact, SiTypescript, SiTailwindcss, SiLaravel,
    SiPostgresql, SiRedis, SiRust, SiNextdotjs, SiKubernetes,
    SiNodedotjs, SiSwift, SiRabbitmq, SiCloudflare,
    SiGoogleplay, SiAppstore, SiItchdotio,
} from 'react-icons/si';
import { FiMail, FiFileText, FiTwitter, FiGithub, FiArrowUpRight } from 'react-icons/fi';
import { LuNavigation2 } from 'react-icons/lu';
import { GenIcon } from 'react-icons/lib';

// a spaceship: the arrow tilted, flying up and to the right
const Ship = props => <LuNavigation2 {...props} style={{ rotate: '45deg' }} />;

// Docker's symbol since November 2026 (from its own docker-logos-26.zip): react-icons still has the old whale
const Docker = GenIcon({ tag: 'svg', attr: { viewBox: '0 -248.5 1251.74 1251.74' }, child: [{ tag: 'path', attr: {
    d: 'M1077.76,0c-75.81,0-137.27,61.46-137.27,137.27C940.48,61.46,879.02,0,803.21,0h-173.98v110.51c0,84.77,68.72,153.49,153.49,153.49h86.97v82.26h-84.37c-131.59,0-238.28-106.66-238.28-238.25V0H223.46C100.04,0,0,100.03,0,223.43v307.8c0,123.4,100.04,223.43,223.46,223.43h561.87c123.42,0,223.46-100.03,223.46-223.43v-267.23h89.46c84.77,0,153.49-68.72,153.49-153.49V0h-173.98Z',
}, child: [] }] });

export const icons = {
    react:       SiReact,
    typescript:  SiTypescript,
    tailwind:    SiTailwindcss,
    laravel:     SiLaravel,
    docker:      Docker,
    postgresql:  SiPostgresql,
    redis:       SiRedis,
    rust:        SiRust,
    next:        SiNextdotjs,
    kubernetes:  SiKubernetes,
    node:        SiNodedotjs,
    swift:       SiSwift,
    rabbitmq:    SiRabbitmq,
    cloudflare:  SiCloudflare,
    github:      FiGithub,
    arrowUpRight: FiArrowUpRight,
    mail:        FiMail,
    twitter:     FiTwitter,
    document:    FiFileText,
    googlePlay:  SiGoogleplay,
    appStore:    SiAppstore,
    ship:        Ship,
    itch:        SiItchdotio,
};

function TopicIcon({ iconName, size = 20, className = "" }) {
    const Icon = icons[iconName];
    return Icon ? <Icon size={size} className={className} /> : null;
}

export default TopicIcon
