import { spawn } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = 'http://localhost'
const API = `${BASE}/api`
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const userDataDir = join(tmpdir(), `codex-chrome-${Date.now()}`)
const results = []

const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`)
}

const fail = (name, error) => {
  record(name, false, error?.message || String(error))
}

const request = async (path, options = {}) => {
  const response = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
  })
  const text = await response.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${text.slice(0, 240)}`)
  }
  return { response, body }
}

const postJson = (path, data, token) =>
  request(path, { method: 'POST', body: JSON.stringify(data), token })

const patchJson = (path, data, token) =>
  request(path, { method: 'PATCH', body: JSON.stringify(data), token })

const putJson = (path, data, token) =>
  request(path, { method: 'PUT', body: JSON.stringify(data), token })

const deleteReq = (path, token) =>
  request(path, { method: 'DELETE', token })

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.events = []
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', reject, { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result)
        return
      }
      this.events.push(message)
    })
  }

  send(method, params = {}) {
    const id = this.nextId++
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP timeout: ${method}`))
        }
      }, 15000)
    })
  }

  close() {
    this.ws.close()
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const waitForChrome = async (port) => {
  for (let i = 0; i < 50; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`)
      if (response.ok) return response.json()
    } catch {}
    await wait(200)
  }
  throw new Error('Chrome DevTools endpoint did not start')
}

const waitForLoad = async (client) => {
  for (let i = 0; i < 60; i += 1) {
    const result = await client.send('Runtime.evaluate', {
      expression: 'document.readyState',
      returnByValue: true,
    })
    if (result.result.value === 'complete') {
      await wait(700)
      return
    }
    await wait(250)
  }
  throw new Error('Page did not finish loading')
}

const navigate = async (client, path) => {
  await client.send('Page.navigate', { url: `${BASE}${path}` })
  await waitForLoad(client)
}

const textIncludes = async (client, needle) => {
  const result = await client.send('Runtime.evaluate', {
    expression: `document.body && document.body.innerText.includes(${JSON.stringify(needle)})`,
    returnByValue: true,
  })
  return Boolean(result.result.value)
}

let chrome

try {
  await mkdir(userDataDir, { recursive: true })

  const publicPages = ['/', '/products', '/login', '/register']
  for (const page of publicPages) {
    try {
      const { response } = await request(`${BASE}${page}`, { headers: { accept: 'text/html' } })
      record(`HTTP page ${page}`, response.status === 200, `status ${response.status}`)
    } catch (error) {
      fail(`HTTP page ${page}`, error)
    }
  }

  let products = []
  let categories = []
  let productId
  try {
    const productResponse = await request('/products/?page=1')
    products = productResponse.body.results || []
    productId = products[0]?.id
    record('Catalog list', products.length > 0, `${products.length} products on page`)
  } catch (error) {
    fail('Catalog list', error)
  }

  try {
    const categoryResponse = await request('/categories/')
    categories = Array.isArray(categoryResponse.body)
      ? categoryResponse.body
      : categoryResponse.body.results || []
    record('Category list', categories.length > 0, `${categories.length} categories`)
  } catch (error) {
    fail('Category list', error)
  }

  try {
    const { body } = await request('/products/?search=a')
    record('Product search', Array.isArray(body.results), `${body.results?.length || 0} matched`)
  } catch (error) {
    fail('Product search', error)
  }

  if (productId) {
    try {
      const { body } = await request(`/products/${productId}/`)
      record('Product detail', body.id === productId, body.name)
    } catch (error) {
      fail('Product detail', error)
    }

    try {
      const { body } = await request(`/products/${productId}/similar/`)
      record('Product similar API', Array.isArray(body), `${body.length} items`)
    } catch (error) {
      fail('Product similar API', error)
    }
  }

  let registeredUserId
  try {
    const username = `webtest_${Date.now()}`
    const { body } = await postJson('/auth/register/', {
      username,
      email: `${username}@example.com`,
      password: 'TestPass123',
    })
    registeredUserId = body.user?.id
    record('Customer register', Boolean(body.access && registeredUserId), `user ${registeredUserId}`)

    try {
      const logout = await postJson('/auth/logout/', { refresh: body.refresh }, body.access)
      record('Customer logout', logout.response.status === 200, 'refresh token blacklisted')
    } catch (error) {
      fail('Customer logout', error)
    }
  } catch (error) {
    fail('Customer register', error)
  }

  let customerToken
  let refreshToken
  let customerId
  try {
    const { body } = await postJson('/auth/login/', {
      username: 'customer01',
      password: 'customer123',
    })
    customerToken = body.access
    refreshToken = body.refresh
    customerId = body.user?.id
    record('Customer login', Boolean(customerToken && customerId), `user ${body.user?.username}`)
  } catch (error) {
    fail('Customer login', error)
  }

  if (customerToken) {
    try {
      const { body } = await request('/users/me/', { token: customerToken })
      record('Profile / me', body.username === 'customer01', `role ${body.role}`)
    } catch (error) {
      fail('Profile / me', error)
    }

    try {
      const { body } = await patchJson(`/users/${customerId}/`, {
        first_name: 'Codex',
        last_name: 'Smoke',
      }, customerToken)
      record('Profile update', body.first_name === 'Codex', `${body.first_name || ''} ${body.last_name || ''}`.trim())
    } catch (error) {
      fail('Profile update', error)
    }

    try {
      const { body } = await postJson('/auth/token/refresh/', { refresh: refreshToken })
      record('Token refresh', Boolean(body.access), 'new access token returned')
    } catch (error) {
      fail('Token refresh', error)
    }

    try {
      await deleteReq('/cart/clear/', customerToken)
      record('Cart clear', true)
    } catch (error) {
      fail('Cart clear', error)
    }

    let itemId
    if (productId) {
      try {
        const { body } = await postJson('/cart/add/', { product_id: productId, quantity: 1 }, customerToken)
        itemId = body.items?.[0]?.id
        record('Cart add item', Boolean(itemId), `${body.items?.length || 0} items`)
      } catch (error) {
        fail('Cart add item', error)
      }
    }

    if (itemId) {
      try {
        const { body } = await putJson('/cart/update/', { item_id: itemId, quantity: 2 }, customerToken)
        record('Cart update quantity', body.items?.[0]?.quantity === 2, `quantity ${body.items?.[0]?.quantity}`)
      } catch (error) {
        fail('Cart update quantity', error)
      }
    }

    try {
      const { body } = await request('/cart/count/', { token: customerToken })
      record('Cart count', typeof body.count === 'number', `count ${body.count}`)
    } catch (error) {
      fail('Cart count', error)
    }

    if (itemId) {
      try {
        const { body } = await deleteReq(`/cart/remove/${itemId}/`, customerToken)
        record('Cart remove item', Array.isArray(body.items) && body.items.length === 0, `${body.items?.length || 0} items`)
      } catch (error) {
        fail('Cart remove item', error)
      }
    }

    if (productId) {
      try {
        const { body } = await postJson('/cart/add/', { product_id: productId, quantity: 1 }, customerToken)
        record('Cart re-add for checkout', Boolean(body.items?.[0]?.id), `${body.items?.length || 0} items`)
      } catch (error) {
        fail('Cart re-add for checkout', error)
      }
    }

    let orderId
    let shipmentId
    try {
      const { body } = await postJson(
        '/orders/create/',
        {
          shipping_address: '123 Test Street, Ho Chi Minh City',
          shipping_name: 'Codex Test Customer',
          shipping_phone: '0900000000',
          payment_method: 'cod',
          note: 'Automated web smoke test',
        },
        customerToken,
      )
      orderId = body.order?.id
      record('Checkout create order', Boolean(orderId), `order ${orderId}, tracking ${body.tracking_code}`)
    } catch (error) {
      fail('Checkout create order', error)
    }

    try {
      const { body } = await request('/orders/', { token: customerToken })
      record('Order history', Array.isArray(body.results), `${body.results?.length || 0} orders visible`)
    } catch (error) {
      fail('Order history', error)
    }

    if (orderId) {
      try {
        const { body } = await request(`/shipping/status/${orderId}/`, { token: customerToken })
        shipmentId = body.id
        record('Shipment status', Boolean(body.tracking_code), body.tracking_code)
      } catch (error) {
        fail('Shipment status', error)
      }
    }

    try {
      const { body } = await postJson(
        '/ai/chatbot',
        {
          query: 'Gợi ý sản phẩm giá tốt',
          user_id: customerId,
          session_id: `smoke-${Date.now()}`,
          chat_history: [],
        },
        customerToken,
      )
      record('Chatbot', Boolean(body.response), `${String(body.response || '').slice(0, 80)}`)
    } catch (error) {
      fail('Chatbot', error)
    }

    try {
      const { body } = await request(`/ai/recommend?user_id=${customerId}&top_k=4`, { token: customerToken })
      record('Personal recommendations', Array.isArray(body.recommendations), `${body.recommendations?.length || 0} items`)
    } catch (error) {
      fail('Personal recommendations', error)
    }

    try {
      const { body } = await request('/ai/recommend/trending', { token: customerToken })
      record('Trending recommendations', Array.isArray(body), `${body.length} items`)
    } catch (error) {
      fail('Trending recommendations', error)
    }

    if (productId) {
      try {
        const { body } = await request(`/ai/recommend/similar/${productId}`, { token: customerToken })
        record('AI similar recommendations', Array.isArray(body), `${body.length} items`)
      } catch (error) {
        fail('AI similar recommendations', error)
      }
    }

    if (shipmentId) {
      try {
        const { body } = await putJson(`/shipping/${shipmentId}/update/`, {
          status: 'in_transit',
          location: 'Kho test',
          note: 'Automated shipment update',
        }, customerToken)
        record('Shipment update direct', body.status === 'in_transit', `shipment ${shipmentId}`)
      } catch (error) {
        fail('Shipment update direct', error)
      }
    }
  }

  let adminToken
  try {
    const { body } = await postJson('/auth/login/', {
      username: 'admin',
      password: 'admin123',
    })
    adminToken = body.access
    record('Admin login', Boolean(adminToken), `role ${body.user?.role}`)
  } catch (error) {
    fail('Admin login', error)
  }

  if (adminToken) {
    try {
      const { body } = await request('/users/', { token: adminToken })
      record('Admin users list', Array.isArray(body), `${body.length} users`)
    } catch (error) {
      fail('Admin users list', error)
    }

    if (registeredUserId) {
      try {
        const { body } = await patchJson(`/users/${registeredUserId}/`, { first_name: 'AdminEdited' }, adminToken)
        record('Admin update user', body.first_name === 'AdminEdited', `user ${registeredUserId}`)
      } catch (error) {
        fail('Admin update user', error)
      }
    }

    let createdProductId
    const categoryId = categories[0]?.id
    if (categoryId) {
      try {
        const { body } = await postJson(
          '/products/',
          {
            name: `Codex Smoke Product ${Date.now()}`,
            price: 99000,
            original_price: 129000,
            stock: 7,
            category: categoryId,
            description: 'Temporary product created by automated smoke test.',
            image_url: 'https://picsum.photos/seed/codex-smoke/400/400',
            rating: 4.5,
            review_count: 1,
            is_active: true,
          },
          adminToken,
        )
        createdProductId = body.id
        record('Admin create product', Boolean(createdProductId), `product ${createdProductId}`)
      } catch (error) {
        fail('Admin create product', error)
      }
    }

    if (createdProductId) {
      try {
        const { body } = await patchJson(`/products/${createdProductId}/`, { stock: 8 }, adminToken)
        record('Admin update product', body.stock === 8, `stock ${body.stock}`)
      } catch (error) {
        fail('Admin update product', error)
      }

      try {
        const response = await deleteReq(`/products/${createdProductId}/`, adminToken)
        record('Admin delete product', response.response.status === 204 || response.response.status === 200, `status ${response.response.status}`)
      } catch (error) {
        fail('Admin delete product', error)
      }
    }

    try {
      const { body } = await request('/orders/', { token: adminToken })
      const orders = body.results || []
      record('Admin orders list', Array.isArray(orders), `${orders.length} orders`)
      const orderToUpdate = orders[0]?.id
      if (orderToUpdate) {
        try {
          const update = await patchJson(`/orders/${orderToUpdate}/status/`, { status: 'delivered' }, adminToken)
          record('Admin update order status', update.body.status === 'delivered', `order ${orderToUpdate}`)
        } catch (error) {
          fail('Admin update order status', error)
        }
      }
    } catch (error) {
      fail('Admin orders list', error)
    }

    try {
      const { body } = await request('/shipping/', { token: adminToken })
      record('Admin shipments list', Array.isArray(body), `${body.length} shipments`)
    } catch (error) {
      fail('Admin shipments list', error)
    }

    try {
      const { body } = await request('/interactions/top-products/?limit=5', { token: adminToken })
      record('Admin top products', Array.isArray(body), `${body.length} rows`)
    } catch (error) {
      fail('Admin top products', error)
    }
  }

  const port = 9224
  chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    BASE,
  ], { stdio: 'ignore' })

  const tabs = await waitForChrome(port)
  const page = tabs.find((tab) => tab.type === 'page') || tabs[0]
  const client = new CdpClient(page.webSocketDebuggerUrl)
  await client.open()
  await client.send('Page.enable')
  await client.send('Runtime.enable')
  await waitForLoad(client)

  for (const [path, marker] of [
    ['/', 'ShopAI'],
    ['/products', 'Sản phẩm'],
    ['/login', 'Đăng nhập'],
    ['/register', 'Đăng ký'],
  ]) {
    try {
      await navigate(client, path)
      const ok = await textIncludes(client, marker)
      record(`UI render ${path}`, ok, `marker "${marker}"`)
    } catch (error) {
      fail(`UI render ${path}`, error)
    }
  }

  try {
    await navigate(client, '/login')
    await client.send('Runtime.evaluate', {
      expression: `
        (() => {
          const setValue = (selector, value) => {
            const input = document.querySelector(selector);
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          };
          setValue('#username', 'customer01');
          setValue('#password', 'customer123');
          document.querySelector('button[type="submit"]').click();
        })();
      `,
    })
    let loggedIn = false
    for (let i = 0; i < 40; i += 1) {
      await wait(250)
      const result = await client.send('Runtime.evaluate', {
        expression: `location.pathname === '/' && Boolean(localStorage.getItem('access_token'))`,
        returnByValue: true,
      })
      if (result.result.value) {
        loggedIn = true
        break
      }
    }
    record('UI login form submit', loggedIn, 'customer01')
  } catch (error) {
    fail('UI login form submit', error)
  }

  if (customerToken) {
    try {
      await client.send('Runtime.evaluate', {
        expression: `
          localStorage.setItem('access_token', ${JSON.stringify(customerToken)});
          localStorage.setItem('refresh_token', ${JSON.stringify(refreshToken)});
          localStorage.setItem('auth-store', JSON.stringify({
            state: { isLoggedIn: true, user: { id: ${customerId}, username: 'customer01', role: 'customer', email: 'customer01@ecom.vn' } },
            version: 0
          }));
        `,
      })
      await navigate(client, '/cart')
      record('UI protected cart route', !(await textIncludes(client, 'Đăng nhập')), 'stayed on protected page')
      await navigate(client, '/chatbot')
      record('UI protected chatbot route', !(await textIncludes(client, 'Đăng nhập')), 'stayed on protected page')
    } catch (error) {
      fail('UI protected customer routes', error)
    }
  }

  if (adminToken) {
    try {
      await client.send('Runtime.evaluate', {
        expression: `
          localStorage.setItem('access_token', ${JSON.stringify(adminToken)});
          localStorage.setItem('auth-store', JSON.stringify({
            state: { isLoggedIn: true, user: { id: 1, username: 'admin', role: 'admin', email: 'admin@ecom.vn' } },
            version: 0
          }));
        `,
      })
      await navigate(client, '/admin')
      record('UI admin route', !(await textIncludes(client, 'Đăng nhập')), 'admin route accessible')
    } catch (error) {
      fail('UI admin route', error)
    }
  }

  client.close()
} finally {
  if (chrome) {
    chrome.kill()
    await new Promise((resolve) => {
      chrome.once('exit', resolve)
      setTimeout(resolve, 2000)
    })
  }
  try {
    await rm(userDataDir, { recursive: true, force: true })
  } catch {}
}

const passed = results.filter((result) => result.ok).length
const failed = results.length - passed
console.log(`SUMMARY passed=${passed} failed=${failed}`)
if (failed > 0) {
  process.exitCode = 1
}
