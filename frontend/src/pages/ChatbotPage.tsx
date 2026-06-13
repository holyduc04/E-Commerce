import React, { useEffect, useMemo, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { MessageSquareText, Send, Trash2 } from 'lucide-react'
import { aiApi } from '../api/aiApi'
import { ChatMessageItem } from '../components/ai/ChatMessage'
import { Button } from '../components/ui/Button'
import { Toast } from '../components/ui/Toast'
import { useAuthStore } from '../store/authStore'
import { ChatMessage } from '../types'

const getChatSessionId = () => {
  const key = 'shopai-chat-session-id'
  const existing = sessionStorage.getItem(key)
  if (existing) {
    return existing
  }

  const generated = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}`
  sessionStorage.setItem(key, generated)
  return generated
}

const getErrorMessage = (error: unknown, fallback: string) => {
  if (isAxiosError(error)) {
    const data = error.response?.data
    if (data && typeof data === 'object') {
      if ('message' in data && typeof data.message === 'string') {
        return data.message
      }
      if ('detail' in data && typeof data.detail === 'string') {
        return data.detail
      }
    }
  }

  return fallback
}

const welcomeMessage: ChatMessage = {
  role: 'assistant',
  content: 'Xin chào! Tôi là trợ lý mua sắm AI của ShopAI. Bạn đang tìm sản phẩm nào hôm nay?',
}

const TypingIndicator: React.FC = () => (
  <div className="flex gap-3">
    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-200 text-gray-600">AI</div>
    <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-gray-100 px-4 py-3">
      {[0, 1, 2].map((dot) => (
        <span
          key={dot}
          className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
          style={{ animationDelay: `${dot * 0.15}s` }}
        />
      ))}
    </div>
  </div>
)

export const ChatbotPage: React.FC = () => {
  const { user } = useAuthStore()
  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMessage])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const sessionId = useMemo(() => getChatSessionId(), [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const handleSendMessage = async () => {
    const trimmedInput = input.trim()
    if (!trimmedInput || loading) {
      return
    }

    const userMessage: ChatMessage = {
      role: 'user',
      content: trimmedInput,
    }

    const nextHistory = [...messages, userMessage]
    setMessages(nextHistory)
    setInput('')
    setLoading(true)

    try {
      const response = await aiApi.chat({
        query: trimmedInput,
        user_id: user?.id ?? 0,
        session_id: sessionId,
        chat_history: nextHistory,
      })

      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          content: response.data.response,
          products: response.data.products,
        },
      ])
    } catch (error) {
      setToast({
        message: getErrorMessage(error, 'Không thể gửi tin nhắn tới AI. Vui lòng thử lại.'),
        type: 'error',
      })
      setMessages((current) => current.slice(0, -1))
    } finally {
      setLoading(false)
    }
  }

  const handleClearHistory = () => {
    setMessages([welcomeMessage])
    setToast({ message: 'Đã xoá lịch sử trò chuyện.', type: 'success' })
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold text-gray-900">
            <MessageSquareText className="text-slate-700" size={30} />
            Chatbot tư vấn AI
          </h1>
          <p className="mt-2 text-sm text-gray-500">Hỏi đáp về sản phẩm, gợi ý lựa chọn và khám phá xu hướng phù hợp với bạn.</p>
        </div>
        <Button variant="secondary" onClick={handleClearHistory} type="button">
          <Trash2 size={16} className="mr-2" />
          Xoá lịch sử
        </Button>
      </div>

      <div className="flex min-h-[70vh] flex-col overflow-hidden rounded-3xl bg-white shadow-sm">
        <div className="scrollbar-hide flex-1 space-y-5 overflow-y-auto bg-gray-50 p-6">
          {messages.map((message, index) => (
            <ChatMessageItem key={`${message.role}-${index}-${message.content.slice(0, 12)}`} message={message} />
          ))}
          {loading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-gray-100 p-4">
          <div className="flex gap-3">
            <textarea
              rows={2}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void handleSendMessage()
                }
              }}
              placeholder="Nhập câu hỏi của bạn về sản phẩm, nhu cầu hoặc gợi ý mua sắm..."
              className="min-h-[3.5rem] flex-1 resize-none rounded-2xl border border-gray-300 px-4 py-3 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <Button onClick={() => void handleSendMessage()} loading={loading} className="self-end" type="button">
              <Send size={16} className="mr-2" />
              Gửi
            </Button>
          </div>
        </div>
      </div>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
