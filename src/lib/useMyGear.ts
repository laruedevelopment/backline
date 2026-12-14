import { useQuery } from '@tanstack/react-query'
import { listGear, listSongGear } from './api'
import { supabase } from './supabase'
import { useAuth } from '../store/useAuth'
import type { GearItem, SongGear } from './myGear'

const NONE: GearItem[] = []
const NO_SONGS: Record<string, SongGear> = {}

/** Mi equipo y lo que marqué en cada canción. Queda guardado en el dispositivo para el escenario sin señal. */
export function useMyGear() {
  const userId = useAuth((s) => s.session?.user.id)
  const enabled = !!supabase && !!userId
  const items = useQuery({ queryKey: ['my-gear', userId], queryFn: listGear, enabled })
  const songs = useQuery({ queryKey: ['song-gear', userId], queryFn: listSongGear, enabled })
  return { userId, items: items.data ?? NONE, songs: songs.data ?? NO_SONGS, loading: items.isLoading || songs.isLoading, failed: items.isError || songs.isError }
}
