import useTranslation from '../i18n';
import { sectionsItems } from '../contents/home';
import TopicIcon from './TopicIcon';

// the tools, as a grid of icons: the ones in use the longest first (`since` in contents/home.js is DD/MM/YYYY)
const sortable = date => date.split('/').reverse().join('');

export default function StackSection() {
    const { t } = useTranslation('index');
    const items = [...sectionsItems.find(s => s.name === 'things_i_work_with').items]
        .sort((a, b) => sortable(a.since).localeCompare(sortable(b.since)));

    return (
        <ul className="grid grid-cols-3 gap-1.5 p-2">
            {items.map((item, i) => (
                <li key={item.title} style={{ '--i': i }} className="ds-card settle flex flex-col items-center gap-1 px-1 py-2 text-center">
                    <TopicIcon iconName={item.iconName} size={20} className="text-[var(--ds-ink)]" />
                    <span className="text-[11px] font-black leading-tight">{t(item.title)}</span>
                </li>
            ))}
        </ul>
    );
}
