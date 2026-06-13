import logging
from decimal import Decimal, InvalidOperation

import requests
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Order, OrderItem
from .serializers import OrderCreateSerializer, OrderSerializer, OrderStatusUpdateSerializer
from .utils import clear_cart, create_shipment, get_cart, log_interaction, process_payment

logger = logging.getLogger(__name__)


def get_user_id(request) -> int | None:
    try:
        if hasattr(request, 'auth') and request.auth is not None:
            return int(request.auth['user_id'])
        return None
    except Exception:
        return None


def get_user_role(request) -> str:
    try:
        if hasattr(request, 'auth') and request.auth is not None:
            return request.auth.get('role', 'customer')
        return 'customer'
    except Exception:
        return 'customer'


class CreateOrderView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = OrderCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=400)

        user_id = get_user_id(request)
        if not user_id:
            return Response({'error': 'invalid_token'}, status=401)

        data = serializer.validated_data
        auth_header = request.META.get('HTTP_AUTHORIZATION', '')

        cart = get_cart(auth_header)
        if not cart:
            return Response({'error': 'cart_service_unavailable', 'message': 'Could not fetch cart'}, status=503)
        if not cart.get('items'):
            return Response({'error': 'empty_cart', 'message': 'Cart is empty'}, status=400)

        try:
            total_price = sum(
                Decimal(str(item['unit_price'])) * item['quantity']
                for item in cart['items']
            )
        except (InvalidOperation, TypeError, ValueError) as e:
            logger.error(f"Failed to calculate total_price: {e}")
            return Response({'error': 'invalid_cart_data', 'message': 'Cart contains invalid price data'}, status=400)
        order = Order.objects.create(
            user_id=user_id,
            total_price=total_price,
            shipping_address=data['shipping_address'],
            shipping_name=data['shipping_name'],
            shipping_phone=data['shipping_phone'],
            note=data.get('note', ''),
            status='pending',
        )
        order_items = []
        for item in cart['items']:
            order_items.append(
                OrderItem(
                    order=order,
                    product_id=item['product_id'],
                    product_name=item['product_name'],
                    product_image=item.get('product_image', ''),
                    quantity=item['quantity'],
                    unit_price=item['unit_price'],
                )
            )
        OrderItem.objects.bulk_create(order_items)

        payment_result = process_payment(order.id, total_price, data['payment_method'])
        if not payment_result or payment_result.get('status') != 'success':
            order.status = 'cancelled'
            order.save()
            logger.warning(f"Order {order.id} cancelled: payment failed")
            return Response(
                {
                    'error': 'payment_failed',
                    'message': 'Payment could not be processed',
                    'order_id': order.id,
                    'order': OrderSerializer(order).data,
                },
                status=402,
            )

        order.status = 'paid'
        order.save()

        shipment = create_shipment(
            order.id,
            data['shipping_address'],
            data['shipping_name'],
            data['shipping_phone'],
        )
        if shipment:
            order.status = 'shipping'
            order.save()

        clear_cart(auth_header)

        for item in cart['items']:
            log_interaction(user_id, item['product_id'], 'purchase')

        logger.info(f"Order {order.id} created successfully for user {user_id}")
        return Response(
            {
                'order': OrderSerializer(order).data,
                'transaction_id': payment_result.get('transaction_id'),
                'tracking_code': shipment.get('tracking_code') if shipment else None,
            },
            status=201,
        )


class OrderListView(ListAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user_id = get_user_id(self.request)
        role = get_user_role(self.request)
        qs = Order.objects.prefetch_related('items').order_by('-created_at')
        if role == 'admin':
            return qs
        return qs.filter(user_id=user_id)


class OrderDetailView(RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user_id = get_user_id(self.request)
        role = get_user_role(self.request)
        qs = Order.objects.prefetch_related('items')
        if role == 'admin':
            return qs
        return qs.filter(user_id=user_id)


class UpdateOrderStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def _cascade_to_shipping(self, order_id: int, new_status: str):
        """Cascade order status change to shipping service."""
        from django.conf import settings
        status_map = {
            'shipping': 'picked_up',
            'delivered': 'delivered',
            'cancelled': 'cancelled',
        }
        shipping_status = status_map.get(new_status)
        if not shipping_status:
            return
        location_map = {
            'picked_up': 'Đang giao hàng',
            'delivered': 'Đã giao thành công',
            'cancelled': 'Đơn hàng đã huỷ',
        }
        note_map = {
            'picked_up': 'Đơn hàng đã được lấy và đang trên đường giao',
            'delivered': 'Đơn hàng đã được giao thành công tới khách hàng',
            'cancelled': 'Đơn hàng đã bị huỷ',
        }
        try:
            # Get shipment by order_id first
            resp = requests.get(
                f"{settings.SHIPPING_SERVICE_URL}/shipping/status/{order_id}/",
                timeout=5,
            )
            if resp.status_code == 200:
                shipment_id = resp.json().get('id')
                if shipment_id:
                    requests.put(
                        f"{settings.SHIPPING_SERVICE_URL}/shipping/{shipment_id}/update/",
                        json={
                            'status': shipping_status,
                            'location': location_map.get(shipping_status, ''),
                            'note': note_map.get(shipping_status, ''),
                        },
                        timeout=5,
                    )
        except Exception as e:
            logger.warning(f"Failed to cascade status to shipping for order {order_id}: {e}")

    def put(self, request, pk):
        return self._update(request, pk)

    def patch(self, request, pk):
        return self._update(request, pk)

    def _update(self, request, pk):
        role = get_user_role(request)
        if role not in ('admin', 'staff'):
            return Response({'error': 'permission_denied'}, status=403)

        serializer = OrderStatusUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=400)

        try:
            order = Order.objects.get(pk=pk)
        except Order.DoesNotExist:
            return Response({'error': 'Order not found'}, status=404)

        new_status = serializer.validated_data['status']
        order.status = new_status
        order.save()

        # Cascade to shipping service
        self._cascade_to_shipping(order.id, new_status)

        logger.info(f"Order {order.id} status updated to {new_status}")
        return Response(OrderSerializer(order).data)


class InternalUpdateOrderStatusView(APIView):
    """Internal-only endpoint for service-to-service calls (no auth required)."""
    permission_classes = []
    authentication_classes = []

    # shipment status → order status mapping
    SHIPMENT_TO_ORDER_STATUS = {
        'picked_up': 'shipping',
        'in_transit': 'shipping',
        'delivered': 'delivered',
        'cancelled': 'cancelled',
        'failed': 'cancelled',
    }

    def post(self, request):
        order_id = request.data.get('order_id')
        shipment_status = request.data.get('shipment_status')

        if not order_id or not shipment_status:
            return Response({'error': 'order_id and shipment_status are required'}, status=400)

        new_order_status = self.SHIPMENT_TO_ORDER_STATUS.get(shipment_status)
        if not new_order_status:
            return Response({'ok': True, 'skipped': True})

        try:
            order = Order.objects.get(pk=order_id)
        except Order.DoesNotExist:
            return Response({'error': 'Order not found'}, status=404)

        # Only advance status forward, never regress
        STATUS_RANK = ['pending', 'confirmed', 'paid', 'shipping', 'delivered', 'cancelled']
        current_rank = STATUS_RANK.index(order.status) if order.status in STATUS_RANK else -1
        new_rank = STATUS_RANK.index(new_order_status) if new_order_status in STATUS_RANK else -1

        if new_order_status == 'cancelled' or new_rank > current_rank:
            order.status = new_order_status
            order.save()
            logger.info(f"[internal] Order {order_id} status synced to {new_order_status} from shipment {shipment_status}")

        return Response({'ok': True, 'order_status': order.status})


class CancelOrderView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        user_id = get_user_id(request)
        try:
            order = Order.objects.get(pk=pk, user_id=user_id)
        except Order.DoesNotExist:
            return Response({'error': 'Order not found'}, status=404)

        if order.status != 'pending':
            return Response({'error': 'only_pending_orders_can_be_cancelled'}, status=400)

        order.status = 'cancelled'
        order.save()
        logger.info(f"Order {order.id} cancelled by user {user_id}")
        return Response(OrderSerializer(order).data)
