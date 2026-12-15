import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { CalendarClock, CalendarDays, Compass, DoorOpen, Home, Music2, Store, Users } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { persistOptions, queryClient } from './lib/queryClient'
import { joinBand, myBands } from './lib/api'
import { supabase } from './lib/supabase'
import { signOutClean, useAuth } from './store/useAuth'
import { BandContext, BandsContext, useActiveBand } from './store/useBandSession'
import TopBar from './components/TopBar'
import OfflineBanner from './components/OfflineBanner'
import ListSkeleton from './components/Skeleton'
import ErrorBoundary from './components/ErrorBoundary'
import UpdateNotice from './components/UpdateNotice'
import Toaster from './components/Toaster'
import { reloadForNewVersion } from './lib/reload'
import ChatDock from './components/ChatDock'
import TermsGate from './components/TermsGate'
import { useWide } from './lib/useWide'
import { useChatUnread, useLiveBookings, useLiveChat, useLiveSocial, usePendingRequests, useSocialBadge } from './lib/useLive'
import { ConfirmHost } from './components/Confirm'
import OnboardingPage from './pages/OnboardingPage'
import JoinPage from './pages/JoinPage'

import { clearPendingInvite, readPendingInvite } from './lib/pendingInvite'
import LoginPage from './pages/LoginPage'
import HomePage from './pages/HomePage'

// Cada pantalla se descarga cuando se abre: el primer arranque es más liviano.
const pageLoaders = {
  LegalPage: () => import('./pages/LegalPage'),
  NewPasswordPage: () => import('./pages/NewPasswordPage'),
  RepertoirePage: () => import('./pages/RepertoirePage'),
  SetlistsPage: () => import('./pages/SetlistsPage'),
  SetlistDetailPage: () => import('./pages/SetlistDetailPage'),
  AgendaPage: () => import('./pages/AgendaPage'),
  EnsayaderosPage: () => import('./pages/EnsayaderosPage'),
  EnsayaderoPage: () => import('./pages/EnsayaderoPage'),
  BusinessLayout: () => import('./pages/business/BusinessLayout'),
  ExplorePage: () => import('./pages/ExplorePage'),
  PublicBandPage: () => import('./pages/PublicBandPage'),
  PublicMusicianPage: () => import('./pages/PublicMusicianPage'),
  LearnPage: () => import('./pages/LearnPage'),
  LessonPage: () => import('./pages/LessonPage'),
  BandPage: () => import('./pages/BandPage'),
  ChatPage: () => import('./pages/ChatPage'),
  MuroPage: () => import('./pages/MuroPage'),
  MercadoPage: () => import('./pages/MercadoPage'),
  ListingPage: () => import('./pages/ListingPage'),
  SharedSetlistPage: () => import('./pages/SharedSetlistPage'),
  FriendsPage: () => import('./pages/FriendsPage'),
  OpeningsPage: () => import('./pages/OpeningsPage'),
  DirectPage: () => import('./pages/DirectPage'),
  ProfilePage: () => import('./pages/ProfilePage'),
  MyGearPage: () => import('./pages/MyGearPage')
}
const LegalPage = lazy(pageLoaders.LegalPage)
const NewPasswordPage = lazy(pageLoaders.NewPasswordPage)
const RepertoirePage = lazy(pageLoaders.RepertoirePage)
const SetlistsPage = lazy(pageLoaders.SetlistsPage)
const SetlistDetailPage = lazy(pageLoaders.SetlistDetailPage)
const AgendaPage = lazy(pageLoaders.AgendaPage)
const EnsayaderosPage = lazy(pageLoaders.EnsayaderosPage)
const EnsayaderoPage = lazy(pageLoaders.EnsayaderoPage)
const BusinessLayout = lazy(pageLoaders.BusinessLayout)
const ExplorePage = lazy(pageLoaders.ExplorePage)
const PublicBandPage = lazy(pageLoaders.PublicBandPage)
const PublicMusicianPage = lazy(pageLoaders.PublicMusicianPage)
const LearnPage = lazy(pageLoaders.LearnPage)
const LessonPage = lazy(pageLoaders.LessonPage)
const BandPage = lazy(pageLoaders.BandPage)
const ChatPage = lazy(pageLoaders.ChatPage)
const MuroPage = lazy(pageLoaders.MuroPage)
const MercadoPage = lazy(pageLoaders.MercadoPage)
const ListingPage = lazy(pageLoaders.ListingPage)
const SharedSetlistPage = lazy(pageLoaders.SharedSetlistPage)
const FriendsPage = lazy(pageLoaders.FriendsPage)
const OpeningsPage = lazy(pageLoaders.OpeningsPage)
const DirectPage = lazy(pageLoaders.DirectPage)
const ProfilePage = lazy(pageLoaders.ProfilePage)
const MyGearPage = lazy(pageLoaders.MyGearPage)

/** Pantallas de formulario o de lectura: no se estiran a todo el ancho de un monitor. */
function Measure({ children }: { children: React.ReactNode }) { return <div className="measure">{children}</div> }


const tabs = [
  { to: '/', label: 'Inicio', icon: Home, match: (p: string) => p === '/' },
  { to: '/repertorio', label: 'Música', icon: Music2, match: (p: string) => p.startsWith('/repertorio') || p.startsWith('/setlists') || p.startsWith('/aprender') },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays, match: (p: string) => p.startsWith('/agenda') || p.startsWith('/ensayaderos') },
  { to: '/explorar/muro', label: 'Comunidad', icon: Compass, match: (p: string) => p.startsWith('/explorar') },
  { to: '/banda', label: 'Banda', icon: Users, match: (p: string) => p.startsWith('/banda') },
]

/** El otro sombrero: cuando el usuario administra su negocio (sala de ensayos), la navegación cambia. */
const businessTabs = [
  { to: '/mi-negocio', label: 'Hoy', icon: CalendarClock, match: (p: string) => p === '/mi-negocio' },
  { to: '/mi-negocio/reservas', label: 'Reservas', icon: CalendarDays, match: (p: string) => p.startsWith('/mi-negocio/reservas') },
  { to: '/mi-negocio/salas', label: 'Salas', icon: DoorOpen, match: (p: string) => p.startsWith('/mi-negocio/salas') },
  { to: '/mi-negocio/perfil', label: 'Perfil', icon: Store, match: (p: string) => p.startsWith('/mi-negocio/perfil') },
  { to: '/', label: 'Mis bandas', icon: Users, match: () => false },
]

const ACTIVE_KEY = 'backline-active-band'
const readActive = () => { try { return localStorage.getItem(ACTIVE_KEY) } catch { return null } }

function WithBand() {
  const userId = useAuth((s) => s.session?.user.id)
  const { data: bands, isLoading, error, refetch } = useQuery({ queryKey: ['bands', userId], queryFn: () => myBands(userId!), enabled: !!userId })
  const [activeId, setActiveId] = useState<string | null>(readActive)
  const qc = useQueryClient()
  const [inviteMsg, setInviteMsg] = useState('')
  const joining = useRef(false)

  // Invitación por link: quien llegó con un código (aunque haya tenido que crear la cuenta antes) entra solo a esa banda.
  useEffect(() => {
    const code = readPendingInvite()
    if (!code || !userId || joining.current) return
    joining.current = true
    joinBand(code)
      .then(async (id) => {
        clearPendingInvite()
        await qc.refetchQueries({ queryKey: ['bands', userId] })
        setActiveId(id)
        try { localStorage.setItem(ACTIVE_KEY, id) } catch { /* solo en memoria */ }
      })
      .catch(() => {
        clearPendingInvite()
        setInviteMsg('Ese link de invitación ya no sirve o venció. Pídele a tu banda uno nuevo.')
      })
  }, [userId, qc])
  const setActive = (id: string) => {
    setActiveId(id)
    try { localStorage.setItem(ACTIVE_KEY, id) } catch { /* sin almacenamiento: queda solo en memoria */ }
  }
  if (isLoading) return <Splash />
  if (error) {
    return (
      <div className="fullscreen-msg" role="alert">
        <div className="brand-big">back<span>line</span></div>
        <p className="page-sub">No pudimos cargar tu banda. Revisa tu conexión.</p>
        <button className="btn primary" onClick={() => void refetch()}>Reintentar</button>
        <button className="link-btn" onClick={() => void signOutClean()}>Cerrar sesión</button>
      </div>
    )
  }
  const list = bands ?? []
  const active = list.find((b) => b.id === activeId) ?? list[0]
  return (
    <BandsContext.Provider value={{ bands: list, setActive }}>
      {active ? (
        <BandContext.Provider value={active}>
          <Shell />
        </BandContext.Provider>
      ) : (
        <>
          {inviteMsg && <p className="form-error" role="alert" style={{ margin: 16, textAlign: 'center' }}>{inviteMsg}</p>}
          <OnboardingPage />
        </>
      )}
    </BandsContext.Provider>
  )
}

function AuthGate() {
  const { session, ready, recovery } = useAuth()
  if (!ready) return <Splash />
  if (recovery && session) return <NewPasswordPage />
  if (supabase && !session) return <LoginPage />
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      {supabase ? <WithBand /> : <Shell />}
      <TermsGate />
      <ConfirmHost />
    </PersistQueryClientProvider>
  )
}

function Splash() {
  return (
    <div className="fullscreen-msg" role="status" aria-busy="true" aria-label="Cargando">
      <div className="brand-big">back<span>line</span></div>
      <div className="skeleton" style={{ width: 140, height: 4 }} />
    </div>
  )
}

function Nav() {
  const { pathname } = useLocation()
  const { count: pending } = usePendingRequests()
  const inBusiness = pathname.startsWith('/mi-negocio')
  const unread = useChatUnread(useActiveBand()?.id)
  const social = useSocialBadge()
  return (
    <nav className="nav" aria-label={inBusiness ? 'Mi negocio' : 'Principal'}>
      <div className="wordmark">back<span>line</span></div>
      {(inBusiness ? businessTabs : tabs).map(({ to, label, icon: Icon, match }) => (
        <NavLink key={to} to={to} className={() => (match(pathname) ? 'active' : '')} aria-current={match(pathname) ? 'page' : undefined}>
          <span className="icon-wrap">
            <Icon size={22} strokeWidth={1.7} aria-hidden />
            {!inBusiness && to.startsWith('/explorar') && social > 0 && <span className="badge" aria-label={`${social} pendientes en amigos`}>{social > 99 ? '99+' : social}</span>}
            {!inBusiness && to === '/banda' && unread > 0 && <span className="badge" aria-label={`${unread} mensajes sin leer en el chat`}>{unread > 99 ? '99+' : unread}</span>}
            {inBusiness && to === '/mi-negocio' && pending > 0 && <span className="badge" aria-label={`${pending} solicitudes de reserva por responder`}>{pending}</span>}
          </span>
          {label}
        </NavLink>
      ))}
      <div className="nav-foot">
        <NavLink to="/mi-negocio">Mi negocio</NavLink>
        <NavLink to="/perfil">Mi perfil</NavLink>
        <NavLink to="/privacidad">Privacidad</NavLink>
        <NavLink to="/terminos">Términos</NavLink>
      </div>
    </nav>
  )
}

function Shell() {
  // Las reservas en vivo solo importan a quien tiene una sala o está mirando reservas: así no se abre un canal de más para todos.
  const { venue: myVenue } = usePendingRequests()
  const { pathname: here } = useLocation()
  useLiveBookings(!!myVenue || here.startsWith('/agenda') || here.startsWith('/ensayaderos') || here.startsWith('/mi-negocio'))
  const activeBand = useActiveBand()
  useLiveChat(activeBand?.id)
  useLiveSocial()
  const { pathname } = useLocation()
  // Con la app ya abierta, se descargan las demás pantallas en un momento libre: al navegar no hay espera.
  useEffect(() => {
    const onPreloadError = (e: Event) => { e.preventDefault(); reloadForNewVersion() }
    window.addEventListener('vite:preloadError', onPreloadError)
    return () => window.removeEventListener('vite:preloadError', onPreloadError)
  }, [])
  useEffect(() => {
    const warm = () => Object.values(pageLoaders).forEach((load) => void load().catch(() => {}))
    const idle = typeof window.requestIdleCallback === 'function'
    const id = idle ? window.requestIdleCallback(warm, { timeout: 4000 }) : window.setTimeout(warm, 2500)
    return () => { if (idle) window.cancelIdleCallback(id); else window.clearTimeout(id) }
  }, [])
  const band = useActiveBand()
  const nav = useNavigate()
  // Al cambiar de banda estando dentro de un setlist, ese setlist no existe en la otra: se vuelve a la lista de setlists.
  const lastBand = useRef(band?.id)
  useEffect(() => {
    if (lastBand.current && band?.id && lastBand.current !== band.id && /^\/setlists\/[^/]+/.test(window.location.pathname.replace(import.meta.env.BASE_URL.replace(/\/$/, ''), ''))) nav('/setlists', { replace: true })
    lastBand.current = band?.id
  }, [band?.id, nav])
  const wide = useWide(1240)
  return (
    <div className="shell">
        <Nav />
        <div className="main">
          <TopBar />
          <OfflineBanner />
          <UpdateNotice />
          <Toaster />
          <main className="content">
            {/* Al cambiar de banda se reinicia la pantalla: nada de lo escrito o generado (códigos, búsquedas, formularios) se arrastra de la anterior. */}
            <ErrorBoundary key={`${band?.id ?? 'local'}${pathname}`} compact>
            <Suspense key={band?.id ?? 'local'} fallback={<ListSkeleton rows={3} />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/repertorio" element={<RepertoirePage />} />
              <Route path="/setlists" element={<SetlistsPage />} />
              <Route path="/setlists/:id" element={<SetlistDetailPage />} />
              <Route path="/agenda" element={<AgendaPage />} />
              <Route path="/ensayaderos" element={<EnsayaderosPage />} />
              <Route path="/ensayaderos/:id" element={<Measure><EnsayaderoPage /></Measure>} />
              <Route path="/mi-negocio/*" element={<BusinessLayout />} />
              <Route path="/explorar" element={<ExplorePage />} />
              <Route path="/explorar/musicos" element={<ExplorePage />} />
              <Route path="/explorar/amigos" element={<FriendsPage />} />
              <Route path="/explorar/muro" element={<MuroPage />} />
              <Route path="/explorar/mercado" element={<MercadoPage />} />
              <Route path="/explorar/mercado/:id" element={<Measure><ListingPage /></Measure>} />
              <Route path="/explorar/buscan" element={<OpeningsPage />} />
              <Route path="/explorar/amigos/:id" element={<Measure><DirectPage /></Measure>} />
              <Route path="/explorar/bandas/:id" element={<Measure><PublicBandPage /></Measure>} />
              <Route path="/explorar/musicos/:id" element={<Measure><PublicMusicianPage /></Measure>} />
              <Route path="/aprender" element={<LearnPage />} />
              <Route path="/aprender/:id" element={<Measure><LessonPage /></Measure>} />
              <Route path="/banda" element={<Measure><BandPage /></Measure>} />
              <Route path="/banda/ajustes" element={<Measure><BandPage view="settings" /></Measure>} />
              <Route path="/banda/chat" element={<Measure><ChatPage /></Measure>} />
              <Route path="/perfil" element={<Measure><ProfilePage /></Measure>} />
              <Route path="/perfil/equipo" element={<Measure><MyGearPage /></Measure>} />
            </Routes>
            </Suspense>
            </ErrorBoundary>
          </main>
        </div>
        {wide && supabase && <ChatDock />}
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <ErrorBoundary>
      <Suspense fallback={<Splash />}>
      <Routes>
        {/* Públicas: se pueden leer antes de registrarse. */}
        <Route path="/privacidad" element={<LegalPage doc="privacy" />} />
        <Route path="/terminos" element={<LegalPage doc="terms" />} />
        <Route path="/unirse/:code" element={<JoinPage />} />
        <Route path="/s/:token" element={<SharedSetlistPage />} />
        <Route path="*" element={<AuthGate />} />
      </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
