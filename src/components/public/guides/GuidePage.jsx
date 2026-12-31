import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { trackEvent } from '../../../lib/telemetry';
import { GUIDES } from './content';

const linkClass = 'underline underline-offset-2 navy-text';

/** Plain text with **bold** and [label](address), which is all a guide needs. */
function RichText({ children }) {
  return children.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i} className="text-slate-900 dark:text-white">{part.slice(2, -2)}</strong>;
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!link) return part;
    const [, label, href] = link;
    return href.startsWith('/')
      ? <Link key={i} to={href} className={linkClass}>{label}</Link>
      : <a key={i} href={href} target="_blank" rel="noreferrer" className={linkClass}>{label}</a>;
  });
}

function Block({ block }) {
  if (typeof block === 'string') return <p><RichText>{block}</RichText></p>;
  if (block.h) return <h2 className="text-2xl font-bold navy-text pt-4">{block.h}</h2>;
  if (block.list) {
    return <ul className="list-disc pl-6 space-y-2">{block.list.map((t) => <li key={t}><RichText>{t}</RichText></li>)}</ul>;
  }
  if (block.steps) {
    return <ol className="list-decimal pl-6 space-y-2">{block.steps.map((t) => <li key={t}><RichText>{t}</RichText></li>)}</ol>;
  }
  const { head, rows } = block.table;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm sm:text-base tabular-nums">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-700">
            {head.map((cell, i) =>
              cell
                ? <th key={cell} scope="col" className={`px-3 py-3 sm:px-5 font-semibold text-slate-700 dark:text-slate-200 ${i ? 'text-right' : 'text-left'}`}>{cell}</th>
                : <td key="corner" />
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, ...cells]) => (
            <tr key={label} className="border-b border-slate-100 dark:border-slate-700/60 last:border-0">
              <th scope="row" className="px-3 py-3 sm:px-5 text-left font-normal">{label}</th>
              {cells.map((cell, i) => (
                <td key={i} className="px-3 py-3 sm:px-5 text-right font-medium text-slate-900 dark:text-white">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function GuidePage() {
  const { slug } = useParams();
  const guide = Object.hasOwn(GUIDES, slug) ? GUIDES[slug] : null;
  if (!guide) return <Navigate to="/guides" replace />;

  const { calculator } = guide;
  return (
    <article className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <p className="text-sm"><Link to="/guides" className={linkClass}>All guides</Link></p>
      <h1 className="mt-4 text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white text-balance">{guide.heading}</h1>
      <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Rules and figures checked {guide.checked}</p>

      <div className="mt-8 space-y-5 text-lg leading-relaxed text-slate-700 dark:text-slate-300">
        {guide.blocks.map((block, i) => <Block key={i} block={block} />)}
        <p>
          <Link
            to={calculator.path}
            onClick={() => trackEvent('guide_cta_clicked', { target: calculator.id, id: slug })}
            className="btn-primary inline-flex items-center gap-1.5 text-base"
          >
            {calculator.label}
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </p>
      </div>

      <div className="mt-10 pt-6 border-t border-slate-200 dark:border-slate-700 text-sm text-slate-600 dark:text-slate-400 space-y-4">
        <p>{guide.notes}</p>
        <h2 className="font-semibold text-slate-900 dark:text-white">Sources</h2>
        <ul className="space-y-1">
          {guide.sources.map(([label, href]) => (
            <li key={href}><a href={href} target="_blank" rel="noreferrer" className={linkClass}>{label}</a></li>
          ))}
        </ul>
        <p>
          FireFed is an educational planning tool, not financial advice, and is not affiliated with any federal
          agency. Confirm a retirement date with your agency HR office or OPM.
        </p>
      </div>
    </article>
  );
}
