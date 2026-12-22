import useTranslation from '../i18n';
import { sectionsItems } from '../contents/home';
import TopicIcon from './TopicIcon';

// the tools, as a grid of icons: the ones in use the longest first (`since` in contents/home.js is DD/MM/YYYY)
const sortable = date => date.split('/').reverse().join('');
export const STACK = [...sectionsItems.find(s => s.name === 'things_i_work_with').items]
    .sort((a, b) => sortable(a.since).localeCompare(sortable(b.since)));

export default function StackSection() {
    const { t } = useTranslation('index');
    const items = STACK;

    // rows of three, then (when the count doesn't divide by three) the last ones of two, wider: no empty cells
    const wide = (Math.ceil(items.length / 3) * 3 - items.length) * 2;

    return (
        <ul className="grid grid-cols-6 gap-1.5 p-2">
            {items.map((item, i) => (
                <li key={item.title} style={{ '--i': i }} className={`${i < items.length - wide ? 'col-span-2' : 'col-span-3'} ds-card settle flex flex-col items-center gap-1 px-1 py-2 text-center`}>
                    <TopicIcon iconName={item.iconName} size={20} className="text-[var(--ds-ink)]" />
                    <span className="text-[11px] font-black leading-tight">{t(item.title)}</span>
                </li>
            ))}
        </ul>
    );
}
