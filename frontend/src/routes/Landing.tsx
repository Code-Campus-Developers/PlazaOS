import { Link } from 'react-router-dom'
import { DashboardMockup } from '../components/landing/DashboardMockup'
import { Footer } from '../components/landing/Footer'
import { Navbar } from '../components/landing/Navbar'

const FEATURES = [
  {
    title: 'Tenant Management',
    description: 'Manage tenant information, units, leases, and occupancy from one place.',
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    title: 'Rent & Payments',
    description: 'Track rent, payments, outstanding balances, and payment history.',
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
        <line x1="1" y1="10" x2="23" y2="10" />
      </svg>
    ),
  },
  {
    title: 'Maintenance',
    description: 'Create, assign, track, and resolve maintenance requests.',
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    ),
  },
  {
    title: 'Plaza Operations',
    description: 'Manage units, facilities, activities, and day-to-day operations.',
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="2" width="16" height="20" rx="2" ry="2" />
        <line x1="9" y1="6" x2="9" y2="6.01" />
        <line x1="15" y1="6" x2="15" y2="6.01" />
        <line x1="9" y1="10" x2="9" y2="10.01" />
        <line x1="15" y1="10" x2="15" y2="10.01" />
        <line x1="9" y1="14" x2="9" y2="14.01" />
        <line x1="15" y1="14" x2="15" y2="14.01" />
        <line x1="9" y1="18" x2="9" y2="18.01" />
        <line x1="15" y1="18" x2="15" y2="18.01" />
      </svg>
    ),
  },
  {
    title: 'Reports & Analytics',
    description: 'Turn plaza data into useful insights and performance reports.',
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
    ),
  },
  {
    title: 'Notifications',
    description: 'Keep tenants, managers, and staff informed with timely notifications.',
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
    ),
  },
]

const STEPS = [
  {
    number: '01',
    title: 'Set Up Your Plaza',
    description: 'Add your properties, units, tenants, and operational information.',
  },
  {
    number: '02',
    title: 'Manage Everything',
    description: 'Handle payments, tenants, maintenance, operations, and communication from one dashboard.',
  },
  {
    number: '03',
    title: 'Understand Your Business',
    description: 'Use reports and analytics to make better decisions.',
  },
]

const BENEFITS = [
  'Save time with streamlined operations',
  'Reduce manual work and human error',
  'Improve tenant communication',
  'Track payments more effectively',
  'Resolve maintenance issues faster',
  'Make data-driven decisions',
]

export function Landing() {
  return (
    <div className="min-h-screen bg-app-canvas text-app-ink">
      <Navbar />

      <main>
        <section className="relative overflow-hidden border-b-2 border-app-ink bg-app-canvas">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-8">
              <div className="max-w-2xl">
                <h1 className="font-display text-5xl font-bold uppercase leading-[0.94] tracking-tight text-app-ink sm:text-6xl lg:text-7xl xl:text-8xl">
                  Manage Your Plaza.
                  <br />
                  <span className="mt-2 inline-block border-2 border-app-ink bg-app-gold px-2 py-1 shadow-button">
                    Smarter.
                  </span>
                </h1>
                <p className="mt-7 max-w-xl text-lg leading-relaxed text-app-ink/75 sm:text-xl">
                  PlazaOS brings tenants, payments, maintenance, operations, and insights together in one powerful platform built for modern plaza management.
                </p>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <Link to="/login" className="inline-flex min-h-[48px] items-center justify-center rounded-md border-2 border-app-ink bg-app-blue px-6 text-[15px] font-semibold text-white shadow-button transition-all hover:bg-app-blue-dark hover:shadow-none">
                    Get Started
                  </Link>
                  <a href="#how-it-works" className="inline-flex min-h-[48px] items-center justify-center rounded-md border-2 border-app-ink bg-app-paper px-6 text-[15px] font-semibold text-app-ink shadow-card transition-colors hover:bg-app-gold">
                    See How It Works
                  </a>
                </div>
              </div>
              <div className="relative mx-auto w-full max-w-2xl lg:pl-6">
                <div aria-hidden="true" className="pointer-events-none absolute -bottom-3 -right-3 z-0 h-full w-full border-2 border-app-ink bg-app-gold" />
                <div className="relative z-10">
                  <DashboardMockup />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-b-2 border-app-ink bg-app-gold">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto">
              <h2 className="font-display text-2xl font-bold uppercase leading-tight text-app-ink sm:text-3xl">Everything you need to run a modern plaza</h2>
              <p className="mt-4 text-base text-app-ink/75">
                PlazaOS centralizes day-to-day property operations into one system, so you can focus on growing your business instead of juggling tools.
              </p>
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-16 bg-app-canvas py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <h2 className="font-display text-3xl font-bold uppercase text-app-ink sm:text-4xl">Everything in one place.</h2>
              <p className="mt-4 text-lg text-app-ink/70">
                A complete toolkit for plaza management, from tenant onboarding to financial reporting.
              </p>
            </div>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div
                  key={feature.title}
                  className="group rounded-lg border-2 border-app-ink bg-app-paper p-6 shadow-card transition-all duration-200 hover:-translate-y-1 hover:bg-white hover:shadow-button"
                >
                  <div className="flex h-12 w-12 items-center justify-center border-2 border-app-ink bg-app-gold text-app-ink transition-colors group-hover:bg-app-blue group-hover:text-white">
                    {feature.icon}
                  </div>
                  <h3 className="mt-5 font-display text-lg font-bold text-app-ink">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-app-ink/70">{feature.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-16 border-y-2 border-app-ink bg-app-blue py-20 text-white lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <h2 className="font-display text-3xl font-bold uppercase text-white sm:text-4xl">How it works</h2>
              <p className="mt-4 text-lg text-white/75">
                Get up and running in minutes, not months.
              </p>
            </div>
            <div className="relative grid gap-8 md:grid-cols-3">
              <div className="absolute left-[16%] right-[16%] top-8 hidden h-0.5 bg-white/35 md:block" />
              {STEPS.map((step) => (
                <div key={step.number} className="relative">
                  <div className="flex flex-col items-center text-center">
                    <div className="relative z-10 flex h-16 w-16 items-center justify-center border-2 border-app-ink bg-app-gold font-display text-xl font-bold text-app-ink shadow-button">
                      {step.number}
                    </div>
                    <h3 className="mt-6 font-display text-lg font-bold text-white">{step.title}</h3>
                    <p className="mt-2 max-w-xs text-sm leading-relaxed text-white/75">{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="solutions" className="scroll-mt-16 bg-app-canvas py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <h2 className="font-display text-3xl font-bold uppercase text-app-ink sm:text-4xl">Your entire plaza at a glance.</h2>
              <p className="mt-4 text-lg text-app-ink/70">
                Get a complete view of your property performance, tenant activity, and operational metrics — all in one place.
              </p>
            </div>
            <div className="relative mx-auto max-w-6xl">
              <div aria-hidden="true" className="pointer-events-none absolute -bottom-3 -right-3 z-0 h-full w-full border-2 border-app-ink bg-app-gold" />
              <div className="relative z-10">
                <DashboardMockup />
              </div>
            </div>
          </div>
        </section>

        <section className="border-y-2 border-app-ink bg-app-paper py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto mb-16">
              <h2 className="font-display text-3xl font-bold uppercase text-app-ink sm:text-4xl">Built for performance</h2>
              <p className="mt-4 text-lg text-app-ink/70">
                Everything you need to run a more efficient, profitable plaza operation.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {BENEFITS.map((benefit) => (
                <div key={benefit} className="flex items-start gap-3 rounded-lg border-2 border-app-ink bg-app-canvas p-5 shadow-card">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border-2 border-app-ink bg-app-gold text-app-ink">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <span className="text-sm font-semibold text-app-ink">{benefit}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="get-started" className="scroll-mt-16 border-t-2 border-app-ink bg-app-ink py-20 text-white lg:py-24">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="font-display text-3xl font-bold uppercase text-white sm:text-4xl">Run your plaza with confidence.</h2>
            <p className="mt-4 text-lg text-white/70">
              Bring your operations, tenants, payments, and insights together with PlazaOS.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link to="/login" className="inline-flex min-h-[48px] items-center justify-center rounded-md border-2 border-app-ink bg-app-gold px-6 text-[15px] font-semibold text-app-ink shadow-button transition-all hover:bg-white hover:shadow-none">
                Get Started
              </Link>
              <Link to="/login" className="inline-flex min-h-[48px] items-center justify-center rounded-md border-2 border-white/50 px-6 text-[15px] font-semibold text-white transition-colors hover:bg-white/10">
                Log In
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  )
}
