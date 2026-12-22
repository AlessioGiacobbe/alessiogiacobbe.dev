import {
    SiReact, SiTypescript, SiTailwindcss, SiLaravel, SiDocker,
    SiPostgresql, SiRedis, SiRust, SiNextdotjs, SiKubernetes,
    SiNodedotjs, SiSwift, SiRabbitmq, SiCloudflare,
    SiGoogleplay, SiAppstore, SiItchdotio,
} from 'react-icons/si';
import { FiMail, FiFileText, FiTwitter, FiGithub, FiArrowUpRight } from 'react-icons/fi';
import { LuNavigation2 } from 'react-icons/lu';

// a spaceship: the arrow tilted, flying up and to the right
const Ship = props => <LuNavigation2 {...props} style={{ rotate: '45deg' }} />;

export const icons = {
    react:       SiReact,
    typescript:  SiTypescript,
    tailwind:    SiTailwindcss,
    laravel:     SiLaravel,
    docker:      SiDocker,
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
