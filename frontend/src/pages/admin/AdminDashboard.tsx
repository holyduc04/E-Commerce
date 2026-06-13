import React, { useEffect, useState } from 'react'
import { BarChart2, Box, ShoppingBag, Users } from 'lucide-react'
import { adminApi } from '../../api/adminApi'
import { AdminLayout } from '../../components/layout/AdminLayout'
import { Spinner } from '../../components/ui/Spinner'

interface StatCardProps {
  label: string
  value: string | number
  icon: React.ElementType
  color: string
}

const StatCard: React.FC<StatCardProps> = ({ label, value, icon: Icon, color }) => (
  <div className="rounded-2xl bg-white p-6 shadow-sm">
    <div className={`mb-3 inline-flex rounded-xl p-3 ${color}`}>
      <Icon size={22} />
    </div>
    <p className="text-sm text-gray-500">{label}</p>
    <p className="mt-1 text-3xl font-bold text-gray-900">{value}</p>
  </div>
)

export const AdminDashboard: React.FC = () => {
  const [userCount, setUserCount] = useState<number>(0)
  const [productCount, setProductCount] = useState<number>(0)
  const [orderCount, setOrderCount] = useState<number>(0)
  const [topProducts, setTopProducts] = useState<Array<{ product_id: number; total_score: number; name?: string }>>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [usersRes, productsRes, ordersRes, topRes] = await Promise.allSettled([
          adminApi.getUsers(),
          adminApi.getProducts(),
          adminApi.getOrders(),
          adminApi.getTopProducts(10),
        ])
        if (usersRes.status === 'fulfilled') setUserCount(Array.isArray(usersRes.value.data) ? usersRes.value.data.length : 0)
        if (productsRes.status === 'fulfilled') setProductCount(productsRes.value.data.count || 0)
        if (ordersRes.status === 'fulfilled') setOrderCount(ordersRes.value.data.count || 0)
        if (topRes.status === 'fulfilled') setTopProducts(topRes.value.data.slice(0, 10))
      } finally {
        setLoading(false)
      }
    }
    void fetchAll()
  }, [])

  if (loading) {
    return (
      <AdminLayout>
        <div className="flex justify-center py-20"><Spinner /></div>
      </AdminLayout>
    )
  }

  return (
    <AdminLayout>
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Dashboard</h1>
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard label="Tổng người dùng" value={userCount} icon={Users} color="bg-slate-100 text-slate-700" />
        <StatCard label="Tổng sản phẩm" value={productCount} icon={Box} color="bg-green-50 text-green-600" />
        <StatCard label="Tổng đơn hàng" value={orderCount} icon={ShoppingBag} color="bg-purple-50 text-purple-600" />
      </div>

      <div className="rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-900">
          <BarChart2 size={20} className="text-orange-500" />
          Top sản phẩm tương tác nhiều nhất
        </h2>
        {topProducts.length === 0 ? (
          <p className="text-sm text-gray-500">Chưa có dữ liệu tương tác.</p>
        ) : (
          <div className="space-y-2">
            {topProducts.map((p, i) => (
              <div key={p.product_id} className="flex items-center gap-3 rounded-xl bg-gray-50 px-4 py-3">
                <span className="w-6 text-center text-sm font-bold text-gray-400">{i + 1}</span>
                <span className="flex-1 text-sm font-medium text-gray-700">Product #{p.product_id}</span>
                <span className="rounded-full bg-orange-100 px-3 py-0.5 text-xs font-medium text-orange-700">
                  score: {p.total_score?.toFixed(1)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  )
}
