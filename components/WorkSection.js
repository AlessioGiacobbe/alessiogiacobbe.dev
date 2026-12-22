import useTranslation from '../i18n';
import { sectionsItems } from '../contents/home';

export const JOBS = sectionsItems.find(s => s.name === 'where_i_have_worked').items;

// what Handheld prints on each job's card: the logo (or the name) as its title, the years on a badge, the role, the name in a pill
export const cardLabel = (item, name, present) => ({
    name,
    period: `${item.since.slice(-4)} - ${item.end ? item.end.slice(-4) : present}`,
    role: item.role.toLowerCase(),
    color: item.color,
    logo: item.logo,
    logoBg: item.logoBg,
    cart: item.cart,
});

// the company's icon, framed like a game's icon on the system menu
const Icon = ({ job, size }) => (
    <img src={job.icon} alt="" className={`${size} shrink-0 rounded-[5px] border border-[#9aa0a8] object-contain p-px shadow-[inset_0_0_0_1px_#fff]`} style={{ background: job.iconBg ?? '#fff' }} />
);

// the jobs are game cards: with one in the console (`card`), its story; else the list, where a tap puts that card in
export default function WorkSection({ card, onInsert }) {
    const { t, lang } = useTranslation('index');
    // DD/MM/YYYY as "mag 2025" / "may 2025"
    const month = d => { const [, m, y] = d.split('/'); return new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' }).format(new Date(y, m - 1)).toLowerCase(); };
    const dates = item => `${month(item.since)} → ${item.end ? month(item.end) : t('present')}`;
    const item = JOBS[card];

    if (item) return (
        <div className="flex flex-col gap-2 p-2">
            <div className="ds-card settle flex items-center gap-2.5">
                <Icon job={item} size="h-10 w-10" />
                <div className="min-w-0 leading-tight">
                    <h3 className="truncate text-[15px] font-black">
                        {item.url ? (
                            <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{t(item.title)}</a>
                        ) : t(item.title)}
                    </h3>
                    <p className="truncate text-xs font-bold">{item.role.toLowerCase()}</p>
                    <p className="num text-[11px] font-bold text-muted">{dates(item)}</p>
                </div>
            </div>
            {item.details?.map((detail, i) => (
                <p key={detail} className="ds-card settle text-xs font-medium leading-snug" style={{ '--i': i + 1 }}>{t(detail)}</p>
            ))}
        </div>
    );

    return (
        <div className="flex flex-col gap-1.5 p-2">
            <p className="settle px-1 text-[11px] font-bold leading-snug text-muted">{t('cards_hint')}</p>
            {JOBS.map((job, i) => (
                <button key={job.title} type="button" onClick={() => onInsert(i)} className="ds-panel ds-slot settle h-11 text-left" style={{ '--i': i + 1 }}>
                    <Icon job={job} size="h-8 w-8" />
                    <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-[13px] font-black">{t(job.title)}</span>
                        <span className="num block text-[11px] font-bold text-muted">{dates(job)}</span>
                    </span>
                </button>
            ))}
        </div>
    );
}
