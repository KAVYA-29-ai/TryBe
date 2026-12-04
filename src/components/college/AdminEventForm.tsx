import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../../context/AppContext';
import { eventService } from '../../services/eventService';

function localDateTime(hoursFromNow: number) {
  const date = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function getEventErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'Unable to create the event.';
  }

  const supabaseError = error as {
    message?: string;
    code?: string;
    details?: string | null;
    hint?: string | null;
  };
  const parts = [
    supabaseError.message,
    supabaseError.details,
    supabaseError.hint,
    supabaseError.code ? `Code: ${supabaseError.code}` : null,
  ].filter((part): part is string => Boolean(part));
  const message = parts.join(' ');

  if (supabaseError.code === 'PGRST204' || supabaseError.code === '42703') {
    return `${message} Check that Supabase migration 007_events.sql has been applied, then refresh the API schema cache.`;
  }
  return message || (error instanceof Error ? error.message : 'Unable to create the event.');
}

export function AdminEventForm({
  collegeId,
  clubId,
  onCreated,
}: {
  collegeId: string;
  clubId?: string;
  onCreated: () => Promise<void>;
}) {
  const { showToast } = useApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [startAt, setStartAt] = useState(() => localDateTime(24));
  const [endAt, setEndAt] = useState(() => localDateTime(26));
  const [capacity, setCapacity] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [isVirtual, setIsVirtual] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!image) {
      setImagePreview('');
      return;
    }
    const previewUrl = URL.createObjectURL(image);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [image]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const start = new Date(startAt);
    const end = new Date(endAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      setError('The event end time must be after its start time.');
      return;
    }

    setError('');
    setIsSaving(true);
    try {
      await eventService.createEvent({
        title,
        description,
        category: category || null,
        location: isVirtual ? 'Online' : location || null,
        isVirtual,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        capacity: capacity ? Number(capacity) : null,
        collegeId,
        clubId,
        image,
      });
      setTitle('');
      setDescription('');
      setCategory('');
      setLocation('');
      setCapacity('');
      setImage(null);
      setIsVirtual(false);
      showToast('Event published successfully.');
      try {
        await onCreated();
      } catch (refreshError) {
        setError(refreshError instanceof Error ? `Event was published, but the event list could not be refreshed: ${refreshError.message}` : 'Event was published, but the event list could not be refreshed.');
      }
    } catch (createError) {
      setError(getEventErrorMessage(createError));
    } finally {
      setIsSaving(false);
    }
  };

  const fieldClassName =
    'w-full rounded-lg border border-outline-variant bg-surface px-md py-sm text-on-surface focus:border-primary focus:outline-none';

  return (
    <form onSubmit={submit} className="rounded-xl border border-primary/30 bg-surface p-lg flex flex-col gap-md">
      <div>
        <h3 className="font-headline-sm text-on-surface">Create an event</h3>
        <p className="mt-xs font-body-sm text-on-surface-variant">Only this college or club’s admins can publish events.</p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-error-container/30 p-md text-error">{error}</p>}
      <label className="font-label-sm text-on-surface">
        Event name
        <input className={`${fieldClassName} mt-xs`} value={title} onChange={event => setTitle(event.target.value)} required minLength={1} maxLength={200} />
      </label>
      <label className="font-label-sm text-on-surface">
        Description
        <textarea className={`${fieldClassName} mt-xs min-h-20 resize-y`} value={description} onChange={event => setDescription(event.target.value)} maxLength={5000} />
      </label>
      <label className="font-label-sm text-on-surface">
        Event image (JPG, PNG, or WebP; up to 10 MB)
        <input
          className={`${fieldClassName} mt-xs file:mr-sm file:rounded-md file:border-0 file:bg-primary-container file:px-sm file:py-xs file:text-on-primary-container`}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={event => setImage(event.target.files?.[0] || null)}
        />
      </label>
      {imagePreview && (
        <div className="relative max-w-md overflow-hidden rounded-lg border border-outline-variant">
          <img src={imagePreview} alt="Event image preview" className="max-h-56 w-full object-cover" />
          <button
            type="button"
            onClick={() => setImage(null)}
            className="absolute right-sm top-sm rounded-md bg-surface px-sm py-xs text-on-surface shadow"
          >
            Remove image
          </button>
        </div>
      )}
      <div className="grid gap-md sm:grid-cols-2">
        <label className="font-label-sm text-on-surface">
          Category
          <input className={`${fieldClassName} mt-xs`} value={category} onChange={event => setCategory(event.target.value)} maxLength={80} />
        </label>
        <label className="font-label-sm text-on-surface">
          Location
          <input className={`${fieldClassName} mt-xs`} value={location} onChange={event => setLocation(event.target.value)} maxLength={300} disabled={isVirtual} required={!isVirtual} />
        </label>
        <label className="font-label-sm text-on-surface">
          Starts
          <input className={`${fieldClassName} mt-xs`} type="datetime-local" value={startAt} onChange={event => setStartAt(event.target.value)} required />
        </label>
        <label className="font-label-sm text-on-surface">
          Ends
          <input className={`${fieldClassName} mt-xs`} type="datetime-local" value={endAt} onChange={event => setEndAt(event.target.value)} required />
        </label>
        <label className="font-label-sm text-on-surface">
          Capacity (optional)
          <input className={`${fieldClassName} mt-xs`} type="number" min={1} value={capacity} onChange={event => setCapacity(event.target.value)} />
        </label>
        <label className="flex items-center gap-sm self-end pb-sm font-label-sm text-on-surface">
          <input type="checkbox" checked={isVirtual} onChange={event => setIsVirtual(event.target.checked)} />
          Online event
        </label>
      </div>
      <button type="submit" disabled={isSaving} className="self-start rounded-lg bg-primary px-lg py-sm font-label-md text-on-primary disabled:opacity-60">
        {isSaving ? 'Publishing...' : 'Publish event'}
      </button>
    </form>
  );
}
