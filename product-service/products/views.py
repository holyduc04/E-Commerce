from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from slugify import slugify

from .filters import ProductFilter
from .models import Category, Product
from .permissions import IsAdminOnly, IsAdminOrStaffOrReadOnly
from .serializers import (
    CategorySerializer,
    ProductCreateUpdateSerializer,
    ProductDetailSerializer,
    ProductListSerializer,
)


class ProductListCreateView(generics.ListCreateAPIView):
    permission_classes = [IsAdminOrStaffOrReadOnly]
    filterset_class = ProductFilter
    search_fields = ['name', 'slug', 'description', 'category__name']
    ordering_fields = ['price', 'created_at', 'updated_at', 'rating', 'review_count', 'stock', 'name']
    ordering = ['-created_at']

    def get_queryset(self):
        queryset = Product.objects.select_related('category').all()
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            queryset = queryset.filter(is_active=True)
        return queryset

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return ProductCreateUpdateSerializer
        return ProductListSerializer


class ProductDetailView(generics.RetrieveUpdateDestroyAPIView):
    def get_queryset(self):
        queryset = Product.objects.select_related('category').all()
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            queryset = queryset.filter(is_active=True)
        return queryset

    def get_serializer_class(self):
        if self.request.method in ('PUT', 'PATCH'):
            return ProductCreateUpdateSerializer
        return ProductDetailSerializer

    def get_permissions(self):
        if self.request.method == 'DELETE':
            permission_classes = [IsAdminOnly]
        elif self.request.method in ('PUT', 'PATCH'):
            permission_classes = [IsAdminOrStaffOrReadOnly]
        else:
            permission_classes = [AllowAny]
        return [permission() for permission in permission_classes]

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        instance.is_active = False
        instance.save(update_fields=['is_active', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class SimilarProductsView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, pk):
        product = get_object_or_404(
            Product.objects.select_related('category').filter(is_active=True),
            pk=pk,
        )
        similar_products = (
            Product.objects.select_related('category')
            .filter(category=product.category, is_active=True)
            .exclude(pk=product.pk)
            .order_by('-rating', '-review_count', '-created_at')[:5]
        )
        serializer = ProductListSerializer(similar_products, many=True, context={'request': request})
        return Response(serializer.data)


class BulkImportView(APIView):
    permission_classes = [IsAdminOnly]

    def post(self, request):
        payload = request.data.get('products', request.data) if isinstance(request.data, dict) else request.data
        if not isinstance(payload, list):
            return Response(
                {'detail': 'Payload must be a JSON array or an object with a products array.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        created_count = 0
        updated_count = 0
        imported_products = []

        with transaction.atomic():
            for index, item in enumerate(payload):
                if not isinstance(item, dict):
                    raise ValidationError({'index': index, 'detail': 'Each product item must be a JSON object.'})

                slug_candidate = item.get('slug') or slugify(item.get('name', ''))
                instance = Product.objects.filter(slug=slug_candidate).first() if slug_candidate else None
                serializer = ProductCreateUpdateSerializer(
                    instance=instance,
                    data=item,
                    partial=instance is not None,
                    context={'request': request},
                )
                try:
                    serializer.is_valid(raise_exception=True)
                except ValidationError as exc:
                    raise ValidationError({'index': index, 'errors': exc.detail}) from exc

                product = serializer.save()
                if instance is None:
                    created_count += 1
                else:
                    updated_count += 1
                imported_products.append({'id': product.id, 'name': product.name, 'slug': product.slug})

        response_status = status.HTTP_201_CREATED if updated_count == 0 else status.HTTP_200_OK
        return Response(
            {
                'created': created_count,
                'updated': updated_count,
                'products': imported_products,
            },
            status=response_status,
        )


class CategoryListCreateView(generics.ListCreateAPIView):
    queryset = Category.objects.all().order_by('name')
    serializer_class = CategorySerializer
    pagination_class = None  # return plain array, not paginated

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            permission_classes = [AllowAny]
        else:
            permission_classes = [IsAdminOnly]
        return [permission() for permission in permission_classes]
