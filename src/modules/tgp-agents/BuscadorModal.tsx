import React, { useState, useEffect, useRef } from 'react';

export interface SearchItem {
  id: string;
  slug: string;
  title: string;
  category: string;
  date?: string;
  excerpt?: string;
  coverImage?: string | null;
  type?: string;
}

export function BuscadorModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [navState, setNavState] = useState<0 | 1 | 2>(0);
  const isNavExpanded = navState === 2;
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SearchItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Cargar índice de búsqueda
  useEffect(() => {
    if (isOpen && items.length === 0) {
      setIsLoading(true);
      fetch('/api/search.json')
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) {
            setItems(data);
          }
        })
        .catch(err => console.error('Error cargando índice de búsqueda:', err))
        .finally(() => setIsLoading(false));
    }
  }, [isOpen, items.length]);

  // Atajos globales
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen(prev => !prev);
      } else if (e.key === 'Escape') {
        if (isOpen) {
          setIsOpen(false);
          setQuery('');
        }
        if (navState !== 0) setNavState(0);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isNavExpanded]);

  // Cerrar menús al hacer scroll
  useEffect(() => {
    const handleScroll = () => {
      if (navState !== 0) setNavState(0);
      // Opcional: ocultar barra de búsqueda si está vacía
      if (isOpen && query.trim() === '') setIsOpen(false);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isNavExpanded, isOpen, query]);

  // Actualizar estado global del documento cuando el menú hamburguesa se expande
  useEffect(() => {
    document.documentElement.setAttribute('data-nav-state', navState.toString());
    if (isNavExpanded) {
      document.documentElement.classList.add('nav-is-expanded');
    } else {
      document.documentElement.classList.remove('nav-is-expanded');
    }
  }, [navState, isNavExpanded]);

  // Enfocar input al abrir
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const filtered = query.trim() === ''
    ? [] // Si no hay búsqueda, no mostramos resultados flotantes en esta versión "nuda"
    : items.filter(item => {
        const q = query.toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.excerpt && item.excerpt.toLowerCase().includes(q)) ||
          item.slug.toLowerCase().includes(q)
        );
      });

  return (
    <div className="relative flex items-center gap-2 md:gap-2.5">
      {/* CONTENEDOR LUPA + INPUT */}
      <div className="toolbar-element flex items-center relative transition-all duration-300">
        <button
          type="button"
          onClick={() => {
            setIsOpen(!isOpen);
            if (!isOpen) setQuery('');
          }}
          title="Buscar (Ctrl + K)"
          className="header-action-btn flex items-center justify-center w-11 h-11 md:w-12 md:h-12 min-w-11 min-h-11 rounded-xl transition-all duration-300 cursor-pointer z-10 relative"
        >
          <svg className="w-5.5 h-5.5 md:w-6 md:h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </button>

        {/* Línea de búsqueda (se expande con presencia cinematográfica y letra gruesa) */}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar temas o ensayos..."
          className={`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] bg-transparent border-b-2 border-black/40 dark:border-white/40 outline-none text-[14px] md:text-[16px] font-sans font-bold tracking-wider uppercase placeholder:text-black/40 dark:placeholder:text-white/40 text-current ${
            isOpen ? 'w-48 md:w-72 opacity-100 ml-2 px-1' : 'w-0 opacity-0 px-0 border-transparent'
          }`}
          style={{ visibility: isOpen ? 'visible' : 'hidden' }}
        />

        {/* Resultados con cuerpo visual sólido y tipografía engrosada */}
        {isOpen && query.trim() !== '' && (
          <div className="absolute top-12 md:top-14 right-0 w-84 md:w-115 flex flex-col gap-1.5 z-50 p-2 sm:p-2.5 rounded-2xl bg-[#0a0b0d]/95 dark:bg-[#0a0b0d]/95 backdrop-blur-2xl border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.95)]">
            {isLoading ? (
              <div className="text-xs font-metadata font-bold tracking-widest uppercase text-current opacity-70 px-3 py-2">Buscando...</div>
            ) : filtered.length === 0 ? (
              <div className="text-xs font-metadata font-bold tracking-widest uppercase text-current opacity-70 px-3 py-2">No encontrado</div>
            ) : (
              filtered.slice(0, 6).map((item) => (
                <a
                  key={item.id || item.slug}
                  href={`/hemeroteca/${item.slug}/`}
                  onClick={() => setIsOpen(false)}
                  className="group/item flex flex-col gap-0.5 px-3.5 py-2.5 rounded-xl bg-white/4 hover:bg-white/12 dark:bg-white/5 dark:hover:bg-white/15 border border-white/10 hover:border-white/25 transition-all duration-200 select-none"
                >
                  {item.category && (
                    <span className="font-metadata font-bold text-[9.5px] uppercase tracking-[0.25em] text-rust-orange">
                      {item.category}
                    </span>
                  )}
                  <span className="font-sans font-bold text-[13.5px] sm:text-[14.5px] uppercase tracking-wide text-white group-hover/item:text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] leading-snug">
                    {item.title}
                  </span>
                </a>
              ))
            )}
          </div>
        )}
      </div>

      {/* BOTÓN SÁNDWICH (3 GUIONES ≡) — solo desktop; en móvil se usa #nav-mobile-btn del Header */}
      <div className="relative hidden lg:block">
        <button
          type="button"
          onClick={() => setNavState(prev => ((prev + 1) % 3) as 0 | 1 | 2)}
          title="Menú"
          className={`header-action-btn flex items-center justify-center w-11 h-11 md:w-12 md:h-12 min-w-11 min-h-11 rounded-xl transition-all duration-300 cursor-pointer ${
            isNavExpanded ? 'is-expanded text-[#EFEBE3]! drop-shadow-[0_0_5px_rgba(239,235,227,0.25)]' : ''
          }`}
        >
          <svg className="w-5.5 h-4.5 md:w-6 md:h-5" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
            <line x1="0" y1="2" x2="18" y2="2" />
            <line x1="0" y1="7" x2="18" y2="7" />
            <line x1="0" y1="12" x2="18" y2="12" />
          </svg>
        </button>

        {/* Menú Desplegable con cuerpo editorial unificado */}
        <div 
          className={`absolute top-12 md:top-14 right-0 w-64 md:w-72 p-2 sm:p-2.5 rounded-2xl bg-[#0a0b0d]/95 dark:bg-[#0a0b0d]/95 backdrop-blur-2xl border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.95)] transition-all duration-300 origin-top-right z-50 flex flex-col gap-1 ${
            isNavExpanded ? 'scale-100 opacity-100 visible' : 'scale-95 opacity-0 invisible pointer-events-none'
          }`}
        >
          {[
            { label: 'Inicio', href: '/' },
            { label: 'Colecciones', href: '/colecciones' },
            { label: 'Archivo', href: '/archivo' },
            { label: 'About', href: '/about' },
            { label: 'Editorial ↗', href: 'https://ediciones.thegreatpuzzleproject.com', external: true },
          ].map(link => (
            <a
              key={link.href}
              href={link.href}
              target={link.external ? '_blank' : undefined}
              rel={link.external ? 'noopener noreferrer' : undefined}
              onClick={() => setNavState(0)}
              className="px-4 py-2.5 rounded-xl bg-white/4 hover:bg-white/12 dark:bg-white/5 dark:hover:bg-white/15 border border-white/10 hover:border-white/25 font-sans font-bold text-[13.5px] sm:text-[14.5px] uppercase tracking-wider text-white hover:text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] transition-all duration-200 select-none block text-left"
            >
              {link.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
