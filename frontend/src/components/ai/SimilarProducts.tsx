import React, { useEffect, useState } from 'react'
import { aiApi } from '../../api/aiApi'
import { Recommendation } from '../../types'
import { ProductCard } from '../products/ProductCard'
import { Spinner } from '../ui/Spinner'

export const SimilarProducts: React.FC<{ productId: number }> = ({ productId }) => {
  const [similar, setSimilar] = useState<Recommendation[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let isMounted = true

    aiApi
      .getSimilar(productId)
      .then((response) => {
        if (isMounted) {
          setSimilar(response.data)
        }
      })
      .catch(() => {
        if (isMounted) {
          setSimilar([])
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false)
        }
      })

    return () => {
      isMounted = false
    }
  }, [productId])

  if (loading) {
    return (
      <div className="flex justify-center py-4">
        <Spinner size="sm" />
      </div>
    )
  }

  if (similar.length === 0) {
    return null
  }

  return (
    <section className="py-6">
      <h3 className="mb-3 text-lg font-bold text-gray-800">Sản phẩm tương tự</h3>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {similar.slice(0, 8).map((item) => (
          <ProductCard key={item.product_id} product={item} />
        ))}
      </div>
    </section>
  )
}
