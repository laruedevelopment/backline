import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ask } from '../lib/confirm'
import { listBlocked, unblockUser } from '../lib/social'
import { supabase } from '../lib/supabase'

/** Personas que bloqueaste, con la opción de desbloquearlas. No se muestra si no hay ninguna. */
export default function BlockedList() {
  const qc = useQueryClient()
  const { data = [] } = useQuery({ queryKey: ['blocked'], queryFn: listBlocked, enabled: !!supabase })
  const undo = useMutation({ mutationFn: (id: string) => unblockUser(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['blocked'] }) })
  if (data.length === 0) return null
  return (
    <>
      <div className="section-title">Personas bloqueadas</div>
      <p className="li-sub wrap">No pueden escribirte ni enviarte solicitudes. Al desbloquear no vuelven a ser amigos solos.</p>
      <div className="list">
        {data.map((p) => (
          <div key={p.id} className="li">
            <div className="li-main"><div className="li-title">{p.name}</div></div>
            <button className="btn sm" disabled={undo.isPending} onClick={async () => { if (await ask({ title: `¿Desbloquear a ${p.name}?`, body: 'Podrá volver a escribirte y enviarte solicitudes.', confirmLabel: 'Desbloquear' })) undo.mutate(p.id) }}>Desbloquear</button>
          </div>
        ))}
      </div>
    </>
  )
}
