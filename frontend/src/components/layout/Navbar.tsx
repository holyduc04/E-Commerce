import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Bot, ClipboardList, LayoutDashboard, LogOut, ShoppingCart, Sparkles, Store, UserCircle } from 'lucide-react'
import { authApi } from '../../api/authApi'
import { useAuthStore } from '../../store/authStore'
import { useCartStore } from '../../store/cartStore'
import { Badge } from '../ui/Badge'

const NavLink: React.FC<{ to: string; icon: React.ReactNode; label: string; active: boolean; hideLabel?: boolean }> = ({
  to, icon, label, active, hideLabel,
}) => (
  <Link
    to={to}
    title={label}
    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all ${
      active ? 'bg-white/20 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`}
  >
    {icon}
    {!hideLabel && <span className="hidden sm:inline">{label}</span>}
  </Link>
)

export const Navbar: React.FC = () => {
  const { user, isLoggedIn, logout, refreshToken } = useAuthStore()
  const { cartCount, clearLocalCart } = useCartStore()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const handleLogout = async () => {
    try {
      if (refreshToken) await authApi.logout(refreshToken)
    } catch {}
    finally {
      logout()
      clearLocalCart()
      navigate('/login')
    }
  }

  const isAdmin = user?.role === 'admin' || user?.role === 'staff'
  const active = (path: string, exact = false) =>
    exact ? pathname === path : pathname === path || pathname.startsWith(path + '/')

  return (
    <nav className="sticky top-0 z-40 border-b border-slate-700/50 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white shadow-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">

        {/* Brand + main nav */}
        <div className="flex items-center gap-4">
          <Link to="/" className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Sparkles size={20} className="text-amber-400" />
            <span className="bg-gradient-to-r from-white to-slate-300 bg-clip-text text-transparent">ShopAI</span>
          </Link>
          <NavLink to="/products" icon={<Store size={16} />} label="Sản phẩm" active={active('/products')} />
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-1">
          {isLoggedIn ? (
            <>
              {isAdmin && (
                <Link
                  to="/admin"
                  title="Admin Panel"
                  className="hidden items-center gap-1.5 rounded-lg bg-violet-500/20 px-3 py-1.5 text-sm font-semibold text-violet-300 ring-1 ring-violet-500/40 transition-all hover:bg-violet-500/30 hover:text-violet-200 sm:flex"
                >
                  <LayoutDashboard size={15} />
                  Admin
                </Link>
              )}

              <NavLink to="/chatbot" icon={<Bot size={18} />} label="Tư vấn AI" active={active('/chatbot')} />

              <NavLink to="/orders" icon={<ClipboardList size={18} />} label="Đơn hàng" active={active('/orders')} />

              <Link
                to="/cart"
                title="Giỏ hàng"
                className={`relative rounded-lg p-2 transition-all ${active('/cart') ? 'bg-white/20 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
              >
                <ShoppingCart size={20} />
                <Badge count={cartCount} />
              </Link>

              <Link
                to="/profile"
                title="Tài khoản"
                className={`hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-all sm:flex ${active('/profile') ? 'bg-white/20 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
              >
                <UserCircle size={18} />
                <span className="max-w-[90px] truncate font-medium">{user?.username ?? 'Tài khoản'}</span>
              </Link>

              <button
                onClick={handleLogout}
                title="Đăng xuất"
                type="button"
                className="rounded-lg p-2 text-slate-400 transition-all hover:bg-red-500/20 hover:text-red-400"
              >
                <LogOut size={18} />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="rounded-lg px-3 py-1.5 text-sm text-slate-300 transition-all hover:bg-white/10 hover:text-white"
              >
                Đăng nhập
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-blue-500 px-3 py-1.5 text-sm font-semibold text-white shadow-md transition-all hover:bg-blue-400"
              >
                Đăng ký
              </Link>
            </div>
          )}
        </div>

      </div>
    </nav>
  )
}

