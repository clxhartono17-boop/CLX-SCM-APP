import React, { useEffect, useState } from 'react';
import { Pencil, Plus, ServerCog } from 'lucide-react';
import type { AuthUser, UserPermissions } from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../utils/apiClient';

const DEFAULT_PERMS: UserPermissions = {
  scm: true,
  ga: false,
  procurement: false,
  vm: false,
  logistic: false,
  approvalCOO: false,
  approvalCFO: false,
  configuration: false,
};

const PERM_LABELS: Array<{ key: keyof UserPermissions; label: string; desc: string }> = [
  { key: 'scm', label: 'Hak Akses - SCM', desc: 'SCM Dept (Full E2E SCM)' },
  { key: 'ga', label: 'Hak Akses - GA', desc: 'GA Dept (Readiness & Stock GA)' },
  { key: 'procurement', label: 'Hak Akses - Procurement', desc: 'Procurement Dept (PO & DB PO)' },
  { key: 'vm', label: 'Hak Akses - VM', desc: 'VM Dept (Vendor & SPK)' },
  { key: 'logistic', label: 'Hak Akses - Logistic', desc: 'Logistic Dept (DO, GR & Stock)' },
  { key: 'approvalCOO', label: 'Approval COO', desc: 'Hak Approve / Reject pengajuan SPK' },
  { key: 'approvalCFO', label: 'Approval CFO', desc: 'Hak Approve / Reject pengajuan PO' },
  { key: 'configuration', label: 'Configuration', desc: 'Akses Manajemen User & Otorisasi' },
];

export function ConfigurationPage() {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [role, setRole] = useState('');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);
  const [permissions, setPermissions] = useState<UserPermissions>(DEFAULT_PERMS);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ users: AuthUser[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi user.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const openCreate = () => {
    setEmail('');
    setUserName('');
    setRole('');
    setPassword('');
    setActive(true);
    setPermissions({ ...DEFAULT_PERMS });
    setModalOpen(true);
  };

  const openEdit = (u: AuthUser) => {
    setEmail(u.email);
    setUserName(u.userName);
    setRole(u.role);
    setPassword('');
    setActive(u.active !== false);
    setPermissions({ ...u.permissions });
    setModalOpen(true);
  };

  const togglePerm = (key: keyof UserPermissions) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          userName,
          role,
          active,
          password: password || undefined,
          permissions,
        }),
      });
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan user Otorisasi.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<AuthUser>[] = [
    {
      key: 'user',
      header: 'User Name & Email',
      render: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-900">{r.userName}</span>
            {r.active === false && <StatusBadge label="Non-Aktif" tone="danger" />}
          </div>
          <div className="font-mono text-[11px] text-slate-500">{r.email}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (r) => <span className="text-xs font-medium text-slate-800">{r.role}</span>,
    },
    {
      key: 'access',
      header: 'Hak Akses Aktif',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {PERM_LABELS.filter((p) => r.permissions[p.key]).map((p) => (
            <StatusBadge
              key={p.key}
              label={p.label}
              tone={
                p.key === 'approvalCOO' || p.key === 'approvalCFO'
                  ? 'success'
                  : p.key === 'configuration'
                    ? 'warning'
                    : 'brand'
              }
            />
          ))}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'center',
      render: (r) => (
        <button
          type="button"
          onClick={() => openEdit(r)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Pencil className="h-3.5 w-3.5" />
          <span>Edit Akses</span>
        </button>
      ),
    },
  ];

  return (
    <Layout
      title="Konfigurasi & Manajemen User (Otorisasi)"
      subtitle="Pengaturan akun dan RBAC matriks tab Otorisasi (A1:J50)"
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah User</span>
        </button>
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="space-y-6">
        {/* Connection Status & Setup Guide */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[#EFF5FB] p-2.5 text-[#0F4C81]">
                <ServerCog className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Koneksi Google Sheets API & Deploy Vercel
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Status saat ini:{' '}
                  <strong className="text-[#0F4C81]">Terhubung ke Google Sheets Produksi</strong>
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs lg:grid-cols-2">
            <div>
              <div className="font-semibold text-slate-800">
                1. Konfigurasi `.env.local` / Environment Variables
              </div>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
{`GOOGLE_SHEET_ID="1AbC...your_spreadsheet_id"
GOOGLE_SERVICE_ACCOUNT_EMAIL="scm-bot@project.iam.gserviceaccount.com"
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n"
JWT_SECRET="minimal-32-karakter-rahasia-produksi"`}
              </pre>
            </div>
            <div className="space-y-2 text-slate-600">
              <div className="font-semibold text-slate-800">2. Langkah Deploy ke Vercel</div>
              <ol className="list-inside list-decimal space-y-1">
                <li>Bagikan Google Sheet Anda ke email Service Account sebagai <strong>Editor</strong>.</li>
                <li>Push repository ke GitHub dan import ke dashboard Vercel.</li>
                <li>Tambahkan 4 Environment Variables di Settings &rarr; Environment Variables Vercel.</li>
                <li>File <code className="font-mono text-slate-900">vercel.json</code> &amp; <code className="font-mono text-slate-900">api/index.mjs</code> otomatis melayani API routes dan SPA frontend.</li>
              </ol>
            </div>
          </div>
        </section>

        <DataTable
          data={users}
          columns={columns}
          loading={loading}
          rowKey={(r) => r.email}
          searchPlaceholder="Cari nama user, email, atau role..."
          searchFilter={(r, q) =>
            r.userName.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q) ||
            r.role.toLowerCase().includes(q)
          }
        />
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Pengaturan Akun & Hak Akses RBAC"
        subtitle="Perubahan hak akses disimpan langsung ke tab Otorisasi."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="u-email" className="mb-1 block text-xs font-semibold text-slate-700">
                Email *
              </label>
              <input
                id="u-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="u-name" className="mb-1 block text-xs font-semibold text-slate-700">
                User Name *
              </label>
              <input
                id="u-name"
                type="text"
                required
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="u-role" className="mb-1 block text-xs font-semibold text-slate-700">
                Role *
              </label>
              <input
                id="u-role"
                type="text"
                required
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="u-pass" className="mb-1 block text-xs font-semibold text-slate-700">
                Password Baru (Opsional saat edit)
              </label>
              <input
                id="u-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kosongkan jika tidak diubah"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div>
              <div className="text-xs font-semibold text-slate-800">Status Akun</div>
              <div className="text-[11px] text-slate-500">
                Akun Non-Aktif otomatis ditolak saat login maupun request API aktif.
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
              />
              <span>{active ? 'Aktif' : 'Non-Aktif'}</span>
            </label>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold text-slate-700">
              Matriks Hak Akses Departemen &amp; Approval (YA / TIDAK)
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {PERM_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 text-xs hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(permissions[item.key])}
                    onChange={() => togglePerm(item.key)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                  />
                  <div>
                    <div className="font-semibold text-slate-800">{item.label}</div>
                    <div className="text-[11px] text-slate-500">{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
            >
              {saving ? 'Menyimpan...' : 'Simpan User'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
