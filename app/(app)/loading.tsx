export default function AppLoading() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-48 rounded bg-slate-200" />
          <div className="h-3.5 w-72 rounded bg-slate-100" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-28 rounded-md bg-slate-200" />
          <div className="h-9 w-32 rounded-md bg-slate-200" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="h-24 rounded-lg border border-slate-200 bg-white p-4">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="mt-3 h-6 w-28 rounded bg-slate-100" />
        </div>
        <div className="h-24 rounded-lg border border-slate-200 bg-white p-4">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="mt-3 h-6 w-28 rounded bg-slate-100" />
        </div>
        <div className="h-24 rounded-lg border border-slate-200 bg-white p-4">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="mt-3 h-6 w-28 rounded bg-slate-100" />
        </div>
        <div className="h-24 rounded-lg border border-slate-200 bg-white p-4">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="mt-3 h-6 w-28 rounded bg-slate-100" />
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="h-4 w-40 rounded bg-slate-200" />
        <div className="mt-4 space-y-2.5">
          <div className="h-9 w-full rounded bg-slate-100" />
          <div className="h-9 w-full rounded bg-slate-100" />
          <div className="h-9 w-full rounded bg-slate-100" />
          <div className="h-9 w-full rounded bg-slate-100" />
        </div>
      </div>
    </div>
  );
}
