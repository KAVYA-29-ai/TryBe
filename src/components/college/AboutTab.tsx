import type { College } from '../../data/types';

export function AboutTab({ college }: { college: College }) {
  return (
    <div className="flex-1 flex flex-col gap-lg max-w-[700px]">
      <section className="bg-surface rounded-xl border border-outline-variant p-lg flex flex-col gap-md">
        <h2 className="font-headline-md text-headline-md text-on-surface">About {college.name}</h2>
        <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
          {college.about || 'This college has not added an about description yet.'}
        </p>
        {(college.location || college.establishedYear || college.website) && (
          <div className="flex flex-wrap gap-md border-t border-outline-variant pt-md text-sm text-on-surface-variant">
            {college.location && <span>{college.location}</span>}
            {college.establishedYear && <span>Established {college.establishedYear}</span>}
            {college.website && (
              <a className="text-primary hover:underline" href={college.website} target="_blank" rel="noreferrer">
                College website
              </a>
            )}
          </div>
        )}
      </section>

      {college.facilities.length > 0 && (
        <section className="flex flex-col gap-md">
          <h3 className="font-headline-sm text-headline-sm font-semibold text-on-surface">Campus facilities</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
            {college.facilities.map(facility => (
              <div key={facility} className="rounded-lg border border-outline-variant bg-surface p-md text-on-surface">
                <span className="material-symbols-outlined mr-sm align-middle text-primary">apartment</span>
                {facility}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
