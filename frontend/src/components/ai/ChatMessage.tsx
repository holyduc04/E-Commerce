import React from 'react'
import { Link } from 'react-router-dom'
import { Bot, User } from 'lucide-react'
import { ChatMessage as ChatMessageType } from '../../types'

interface Props {
  message: ChatMessageType
}

export const ChatMessageItem: React.FC<Props> = ({ message }) => {
  const isUser = message.role === 'user'

  return (
    <div className={`flex gap-3 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div
        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${isUser ? 'bg-blue-600' : 'bg-gray-200'}`}
      >
        {isUser ? <User size={16} className="text-white" /> : <Bot size={16} className="text-gray-600" />}
      </div>
      <div className={`flex max-w-[75%] flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}>
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${isUser ? 'rounded-tr-sm bg-blue-600 text-white' : 'rounded-tl-sm bg-gray-100 text-gray-800'}`}
        >
          {message.content}
        </div>
        {!isUser && message.products && message.products.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {message.products.slice(0, 3).map((product) => (
              <Link
                key={product.id}
                to={`/products/${product.id}`}
                className="w-28 flex-shrink-0 rounded-lg border bg-white p-2 text-xs transition-shadow hover:shadow-md"
              >
                <img src={product.image_url} alt={product.name} className="mb-1 h-16 w-full rounded object-cover" />
                <p className="line-clamp-2 font-medium">{product.name}</p>
                <p className="font-bold text-blue-600">{Number(product.price).toLocaleString('vi-VN')}đ</p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
