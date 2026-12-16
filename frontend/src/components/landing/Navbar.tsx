import { useState } from 'react'
import { Link } from 'react-router-dom'

const NAV_LINKS = [
  { label: 'Features', href: '#features' },
  { label: 'Solutions', href: '#solutions' },
  { label: 'How It Works', href: '#how-it-works' },
]

export function Navbar() {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <header className="sticky top-0 z-50 border-b-2 border-app-ink bg-app-paper/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-[76px] items-center justify-between">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2 border-2 border-app-ink bg-white px-2 py-1 shadow-card">
              <img src="/PlazaOS%20logo.png" alt="PlazaOS" className="h-8 w-auto" />
            </Link>
            <nav className="hidden items-center gap-6 md:flex">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  className="text-sm font-semibold text-app-ink/70 transition-colors hover:text-app-blue"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <Link to="/login" className="inline-flex min-h-[44px] items-center justify-center rounded-md border-2 border-app-ink bg-app-paper px-4 text-[15px] font-semibold text-app-ink shadow-card transition-colors hover:bg-app-gold">
              Log In
            </Link>
            <Link to="/login" className="inline-flex min-h-[44px] items-center justify-center rounded-md border-2 border-app-ink bg-app-blue px-4 text-[15px] font-semibold text-white shadow-button transition-all hover:bg-app-blue-dark hover:shadow-none">
              Get Started
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className="flex h-11 w-11 items-center justify-center border-2 border-app-ink bg-app-gold text-app-ink transition-colors hover:bg-white md:hidden"
            aria-label="Toggle menu"
            aria-expanded={isOpen}
          >
            {isOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            )}
          </button>
        </div>

        {isOpen && (
          <div className="border-t-2 border-app-ink pb-4 pt-3 md:hidden">
            <nav className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  className="rounded-md px-3 py-3 text-sm font-semibold text-app-ink transition-colors hover:bg-app-gold"
                  onClick={() => setIsOpen(false)}
                >
                  {link.label}
                </a>
              ))}
            </nav>
            <div className="mt-3 flex flex-col gap-2">
              <Link to="/login" className="inline-flex min-h-[44px] items-center justify-center rounded-md border-2 border-app-ink bg-app-paper px-4 text-[15px] font-semibold text-app-ink transition-colors hover:bg-app-gold">
                Log In
              </Link>
              <Link to="/login" className="inline-flex min-h-[44px] items-center justify-center rounded-md border-2 border-app-ink bg-app-blue px-4 text-[15px] font-semibold text-white shadow-button transition-all hover:bg-app-blue-dark hover:shadow-none">
                Get Started
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  )
}
