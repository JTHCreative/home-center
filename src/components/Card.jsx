// Surface container used across pages.
export default function Card({ className = '', children, glow = false, ...rest }) {
  return (
    <div
      className={[
        'rounded-2xl border border-border bg-surface p-5',
        glow ? 'shadow-glow' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </div>
  )
}

// `center` sits in the middle of the header, whatever is beside it; on narrow
// screens it takes its own centered line below the title.
export function PageHeader({ title, subtitle, center, children }) {
  return (
    <div
      className={
        center
          ? 'mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-4 gap-y-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]'
          : 'mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3'
      }
    >
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-white sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-400">{subtitle}</p>}
      </div>
      {center ? (
        <>
          <div className="order-last col-span-2 justify-self-center lg:order-none lg:col-span-1">{center}</div>
          <div className="justify-self-end whitespace-nowrap">{children}</div>
        </>
      ) : (
        children
      )}
    </div>
  )
}
