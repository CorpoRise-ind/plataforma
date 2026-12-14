'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, Check, Copy, Eye, EyeOff, KeyRound, Pencil, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { toast } from '@/components/ui/Toaster';
import { createClient } from '@/lib/supabase/client';
import { cn, formatDate, timeAgo } from '@/lib/format';
import { generatePassword, validateUserInput } from '@/lib/validation';

async function api(url, method, body) {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export function UsersManager({ users, courses, enrollments, progress }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const rows = useMemo(() => {
    return users.map((u) => {
      const courseIds = enrollments.filter((e) => e.user_id === u.id).map((e) => e.course_id);
      const mine = progress.filter((p) => p.user_id === u.id);
      const avg = courseIds.length
        ? Math.round(
            courseIds.reduce((acc, id) => acc + (mine.find((p) => p.course_id === id)?.progress_percentage || 0), 0) / courseIds.length,
          )
        : 0;
      const lastActivity = mine.map((p) => p.updated_at).sort().at(-1);
      return { ...u, courseIds, avg, lastActivity };
    });
  }, [users, enrollments, progress]);

  const q = query.trim().toLowerCase();
  const visible = rows.filter((u) => !q || u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));

  const confirmDelete = async () => {
    setDeleteLoading(true);
    try {
      await api(`/api/admin/users/${deleting.id}`, 'DELETE');
      toast.success(`${deleting.full_name || deleting.email} fue eliminado.`);
      setDeleting(null);
      router.refresh();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Usuarios"
        description={`${users.length} estudiante${users.length === 1 ? '' : 's'} registrados. Solo tú puedes crear cuentas.`}
        actions={
          <Button onClick={() => setCreating(true)}>
            <UserPlus className="h-4 w-4" /> Nuevo usuario
          </Button>
        }
      />

      {users.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Aún no hay estudiantes"
          description="Crea la primera cuenta y asígnale cursos. Le compartirás su correo y contraseña."
          action={
            <Button onClick={() => setCreating(true)}>
              <UserPlus className="h-4 w-4" /> Crear estudiante
            </Button>
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 p-3 sm:p-4 dark:border-slate-800">
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                className="input pl-9"
                placeholder="Buscar por nombre o correo…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {visible.map((u) => (
              <li key={u.id} className="grid gap-3 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] md:items-center md:gap-6 md:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={u.full_name || u.email} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{u.full_name || '—'}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{u.email}</p>
                  </div>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <Badge tone={u.courseIds.length ? 'brand' : 'slate'}>
                    <BookOpen className="h-3.5 w-3.5" /> {u.courseIds.length} curso{u.courseIds.length === 1 ? '' : 's'}
                  </Badge>
                  <p className="mt-1">Alta: {formatDate(u.created_at)}</p>
                </div>
                <div>
                  <ProgressBar value={u.avg} size="sm" showLabel />
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Última actividad: {timeAgo(u.lastActivity)}</p>
                </div>
                <div className="flex gap-1 md:justify-end">
                  <Button variant="secondary" size="sm" onClick={() => setAssigning(u)}>
                    <BookOpen className="h-3.5 w-3.5" /> Asignar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(u)} aria-label="Editar usuario">
                    <Pencil className="h-3.5 w-3.5" />
                    <span className="md:hidden">Editar</span>
                  </Button>
                  <Button variant="danger-ghost" size="sm" onClick={() => setDeleting(u)} aria-label="Eliminar usuario">
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="md:hidden">Eliminar</span>
                  </Button>
                </div>
              </li>
            ))}
            {visible.length === 0 && <li className="p-8 text-center text-sm text-slate-500">Sin coincidencias.</li>}
          </ul>
        </div>
      )}

      <CreateUserModal
        open={creating}
        courses={courses}
        onClose={() => setCreating(false)}
        onCreated={() => router.refresh()}
      />
      {assigning && (
        <AssignCoursesModal
          user={assigning}
          courses={courses}
          onClose={() => setAssigning(null)}
          onSaved={() => {
            setAssigning(null);
            router.refresh();
          }}
        />
      )}
      {editing && (
        <EditUserModal
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={deleteLoading}
        title="Eliminar estudiante"
        confirmLabel="Eliminar definitivamente"
        message={
          <>
            Se eliminará la cuenta de <b>{deleting?.full_name || deleting?.email}</b> junto con sus inscripciones y todo su progreso.
            Esta acción no se puede deshacer.
          </>
        }
      />
    </>
  );
}

/* ------------------------------------------------------------------------- */

function PasswordInput({ id, value, onChange, onGenerate, placeholder }) {
  const [show, setShow] = useState(true);
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          className="input pr-10 font-mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="new-password"
          placeholder={placeholder}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center text-slate-400 hover:text-slate-600"
          aria-label={show ? 'Ocultar' : 'Mostrar'}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <Button variant="secondary" onClick={onGenerate} title="Generar contraseña segura">
        <KeyRound className="h-4 w-4" />
        <span className="hidden sm:inline">Generar</span>
      </Button>
    </div>
  );
}

function CourseChecklist({ courses, selected, onToggle }) {
  const [filter, setFilter] = useState('');
  const list = courses.filter((c) => c.title.toLowerCase().includes(filter.trim().toLowerCase()));
  if (!courses.length) {
    return <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800/50">Aún no hay cursos. Súbelos en la sección Cursos.</p>;
  }
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700">
      {courses.length > 6 && (
        <div className="border-b border-slate-200 p-2 dark:border-slate-700">
          <input className="input py-2" placeholder="Filtrar cursos…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
      )}
      <ul className="scrollbar-thin max-h-64 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {list.map((c) => {
          const checked = selected.has(c.id);
          return (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                  checked={checked}
                  onChange={() => onToggle(c.id)}
                />
                <span className="min-w-0 flex-1 truncate text-sm">{c.title}</span>
                {c.is_open && <Badge tone="green">Abierto</Badge>}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function useToggleSet(initial = []) {
  const [set, setSet] = useState(() => new Set(initial));
  const toggle = (id) =>
    setSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return [set, toggle, setSet];
}

function CreateUserModal({ open, courses, onClose, onCreated }) {
  const [form, setForm] = useState({ full_name: '', email: '', password: generatePassword() });
  const [selected, toggle, setSelected] = useToggleSet();
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [created, setCreated] = useState(null);
  const [copied, setCopied] = useState(false);

  const reset = () => {
    setForm({ full_name: '', email: '', password: generatePassword() });
    setSelected(new Set());
    setErrors({});
    setCreated(null);
    setCopied(false);
  };

  const close = () => {
    reset();
    onClose();
  };

  const submit = async (e) => {
    e?.preventDefault();
    const v = validateUserInput(form);
    setErrors(v);
    if (Object.keys(v).length) return;
    setLoading(true);
    try {
      const data = await api('/api/admin/users', 'POST', { ...form, course_ids: [...selected] });
      if (data.warning) toast.error(data.warning);
      setCreated({ ...form, email: form.email.trim().toLowerCase(), courses: selected.size });
      onCreated();
    } catch (err) {
      setErrors({ form: err.message });
    } finally {
      setLoading(false);
    }
  };

  const credentials = created
    ? `Acceso a la plataforma\n${window.location.origin}/login\nCorreo: ${created.email}\nContraseña: ${created.password}`
    : '';

  const copy = async () => {
    await navigator.clipboard.writeText(credentials);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={close}
        title="¡Usuario creado!"
        description="Comparte estas credenciales con el estudiante. Por seguridad no se volverán a mostrar."
        footer={
          <>
            <Button variant="secondary" onClick={reset}>
              <UserPlus className="h-4 w-4" /> Crear otro
            </Button>
            <Button onClick={close}>Listo</Button>
          </>
        }
      >
        <div className="rounded-xl bg-slate-50 p-4 font-mono text-sm whitespace-pre-wrap dark:bg-slate-800/60">{credentials}</div>
        <Button variant="secondary" className="mt-3 w-full" onClick={copy}>
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copiado' : 'Copiar credenciales'}
        </Button>
        <p className="mt-3 text-xs text-slate-500">Cursos asignados: {created.courses}</p>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Nuevo estudiante"
      description="La cuenta queda activa de inmediato; no se envía correo de confirmación."
      size="lg"
      dismissible={!loading}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={loading}>
            Crear usuario
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre completo" htmlFor="full_name" error={errors.full_name}>
            <input
              id="full_name"
              className="input"
              value={form.full_name}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder="Ana López"
            />
          </Field>
          <Field label="Correo electrónico" htmlFor="new_email" error={errors.email}>
            <input
              id="new_email"
              type="email"
              className="input"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="ana@correo.com"
            />
          </Field>
        </div>
        <Field label="Contraseña" htmlFor="new_password" error={errors.password} hint="Mínimo 8 caracteres. Puedes generar una segura.">
          <PasswordInput
            id="new_password"
            value={form.password}
            onChange={(password) => setForm((f) => ({ ...f, password }))}
            onGenerate={() => setForm((f) => ({ ...f, password: generatePassword() }))}
          />
        </Field>
        <Field label={`Asignar cursos (${selected.size})`}>
          <CourseChecklist courses={courses} selected={selected} onToggle={toggle} />
        </Field>
        {errors.form && <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{errors.form}</p>}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function AssignCoursesModal({ user, courses, onClose, onSaved }) {
  const [selected, toggle] = useToggleSet(user.courseIds);
  const [loading, setLoading] = useState(false);

  const save = async () => {
    setLoading(true);
    const supabase = createClient();
    const before = new Set(user.courseIds);
    const toAdd = [...selected].filter((id) => !before.has(id));
    const toRemove = [...before].filter((id) => !selected.has(id));
    try {
      if (toAdd.length) {
        const { error } = await supabase
          .from('enrollments')
          .insert(toAdd.map((course_id) => ({ user_id: user.id, course_id })));
        if (error) throw error;
      }
      if (toRemove.length) {
        const { error } = await supabase.from('enrollments').delete().eq('user_id', user.id).in('course_id', toRemove);
        if (error) throw error;
      }
      toast.success('Cursos actualizados.');
      onSaved();
    } catch (e) {
      toast.error(e.message);
      setLoading(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Asignar cursos"
      description={`${user.full_name || user.email} verá estos cursos en su panel.`}
      dismissible={!loading}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={save} loading={loading}>
            Guardar ({selected.size})
          </Button>
        </>
      }
    >
      <CourseChecklist courses={courses} selected={selected} onToggle={toggle} />
      <p className="mt-3 text-xs text-slate-500">
        Quitar un curso oculta el acceso, pero conserva el progreso por si lo vuelves a asignar.
      </p>
    </Modal>
  );
}

function EditUserModal({ user, onClose, onSaved }) {
  const [form, setForm] = useState({ full_name: user.full_name, email: user.email, password: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const save = async () => {
    const changes = {};
    if (form.full_name.trim() !== user.full_name) changes.full_name = form.full_name;
    if (form.email.trim().toLowerCase() !== user.email) changes.email = form.email;
    if (form.password) changes.password = form.password;
    const v = validateUserInput(changes, { partial: true });
    setErrors(v);
    if (Object.keys(v).length) return;
    if (!Object.keys(changes).length) return onClose();
    setLoading(true);
    try {
      await api(`/api/admin/users/${user.id}`, 'PATCH', changes);
      toast.success(changes.password ? 'Usuario actualizado. Comparte la nueva contraseña.' : 'Usuario actualizado.');
      onSaved();
    } catch (e) {
      setErrors({ form: e.message });
      setLoading(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Editar estudiante"
      dismissible={!loading}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={save} loading={loading}>
            Guardar cambios
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nombre completo" htmlFor="edit_name" error={errors.full_name}>
          <input id="edit_name" className="input" value={form.full_name} onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))} />
        </Field>
        <Field label="Correo electrónico" htmlFor="edit_email" error={errors.email}>
          <input id="edit_email" type="email" className="input" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
        </Field>
        <Field
          label="Nueva contraseña"
          htmlFor="edit_password"
          error={errors.password}
          hint="Déjala vacía para conservar la actual."
        >
          <PasswordInput
            id="edit_password"
            value={form.password}
            placeholder="Sin cambios"
            onChange={(password) => setForm((f) => ({ ...f, password }))}
            onGenerate={() => setForm((f) => ({ ...f, password: generatePassword() }))}
          />
        </Field>
        {errors.form && (
          <p className={cn('rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300')}>{errors.form}</p>
        )}
      </div>
    </Modal>
  );
}
