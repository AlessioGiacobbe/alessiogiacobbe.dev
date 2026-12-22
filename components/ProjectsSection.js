import { useState, useEffect } from 'react';
import useTranslation from '../i18n';
import { sectionsItems } from '../contents/home';
import TopicIcon from './TopicIcon';

export const LINK_LABELS = {
    github: 'GitHub',
    googlePlay: 'Google Play',
    appStore: 'App Store',
    arrowUpRight: 'website',
    itch: 'itch.io',
};

export default function ProjectsSection() {
    const { t } = useTranslation('index');
    const section = sectionsItems.find(s => s.name === 'things_i_did');
    const [items, setItems] = useState(section.items);

    useEffect(() => {
        setItems([...section.items].sort(() => Math.random() - 0.5));
    }, []);

    return (
        <ul className="flex flex-col gap-2 p-2">
            {items.map((item, i) => (
                <li key={item.title} className="ds-card settle" style={{ '--i': i }}>
                    <div className="flex items-start justify-between gap-2">
                        <h3 className="flex items-center gap-1 text-sm font-black leading-tight">
                            {item.icon && <TopicIcon iconName={item.icon} size={13} className="shrink-0 text-[var(--ds-ink)]" />}
                            {t(item.title)}
                        </h3>
                        <div className="-mr-0.5 flex shrink-0 gap-1">
                            {item.links?.map(link => (
                                <a key={link.link} href={link.link} target="_blank" rel="noopener noreferrer"
                                    aria-label={`${t(item.title)} on ${LINK_LABELS[link.icon]}`}
                                    className="ds-btn">
                                    <TopicIcon iconName={link.icon} size={11} />
                                </a>
                            ))}
                        </div>
                    </div>
                    {item.description && <p className="mt-0.5 text-xs font-semibold leading-snug text-muted">{t(item.description)}</p>}
                </li>
            ))}
        </ul>
    );
}
