import { Link } from 'react-router-dom';
import { findPublicPage } from '../../../lib/seo/pages';
import { GUIDES } from './content';

export default function GuidesIndex() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">Federal retirement guides</h1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
        One question each, with a worked example, the official sources, and a free calculator to run your own figures.
      </p>
      <ul className="mt-10 space-y-6">
        {Object.entries(GUIDES).map(([slug, guide]) => (
          <li key={slug} className="card p-6">
            <h2 className="text-xl font-semibold">
              <Link to={`/guides/${slug}`} className="navy-text hover:underline">{guide.heading}</Link>
            </h2>
            <p className="mt-2 text-slate-600 dark:text-slate-300">{findPublicPage(`/guides/${slug}`)?.description}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
