import React from 'react'
import { Link } from 'react-router-dom'
import { ShoppingCart, Star } from 'lucide-react'
import { Product, Recommendation } from '../../types'

interface ProductCardProps {
  product:
    | Product
    | Recommendation
    | {
        product_id?: number
        id?: number
        name: string
        price: string | number
        image_url: string
        category?: string | { name: string }
        rating?: number
      }
  onAddToCart?: (productId: number) => void
}

export const ProductCard: React.FC<ProductCardProps> = ({ product, onAddToCart }) => {
  const id = ('id' in product ? product.id : product.product_id) ?? 0
  const categoryName =
    typeof product.category === 'object' && product.category
      ? (product.category as { name: string }).name
      : ((product.category as string | undefined) ?? '')
  const price = Number(product.price)

  return (
    <div className="group overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm transition-shadow hover:shadow-md">
      <Link to={`/products/${id}`}>
        <div className="aspect-square overflow-hidden bg-gray-100">
          <img
            src={product.image_url || `https://picsum.photos/seed/${id}/400/400`}
            alt={product.name}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </div>
      </Link>
      <div className="p-3">
        <p className="mb-1 text-xs font-medium text-slate-500">{categoryName}</p>
        <Link to={`/products/${id}`}>
          <h3 className="line-clamp-2 text-sm font-semibold text-gray-800 transition-colors hover:text-slate-600">
            {product.name}
          </h3>
        </Link>
        {'rating' in product && product.rating !== undefined && (
          <div className="mt-1 flex items-center gap-1">
            <Star size={12} fill="#f59e0b" className="text-amber-400" />
            <span className="text-xs text-gray-500">{product.rating.toFixed(1)}</span>
          </div>
        )}
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-base font-bold text-slate-800">{price.toLocaleString('vi-VN')}đ</span>
          {onAddToCart && (
            <button
              onClick={(event) => {
                event.preventDefault()
                onAddToCart(id)
              }}
              className="rounded-lg bg-slate-800 p-1.5 text-white transition-colors hover:bg-slate-700"
              title="Thêm vào giỏ"
              type="button"
            >
              <ShoppingCart size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
