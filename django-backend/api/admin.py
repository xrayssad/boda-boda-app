from django.contrib import admin

from .models import Driver, Profile, PromoCode, RideRequest, SOSAlert, WalletTransaction


@admin.register(RideRequest)
class RideRequestAdmin(admin.ModelAdmin):
    list_display = ['id', 'customer_name', 'rider_name', 'pickup_location', 'dropoff_location', 'vehicle_type',
                    'estimated_cost', 'payment_method', 'status', 'created_at']
    list_filter = ['status', 'vehicle_type', 'payment_method', 'created_at']
    search_fields = ['customer_name', 'rider_name', 'pickup_location', 'dropoff_location']
    readonly_fields = ['created_at', 'updated_at']
    raw_id_fields = ['customer', 'driver', 'declined_by']


@admin.register(Driver)
class DriverAdmin(admin.ModelAdmin):
    list_display = ['user', 'plate', 'vehicle_type', 'battery_kwh', 'battery_percent', 'is_verified', 'is_online', 'is_bot']
    list_filter = ['vehicle_type', 'is_verified', 'is_online', 'is_bot']


@admin.register(PromoCode)
class PromoCodeAdmin(admin.ModelAdmin):
    list_display = ['code', 'percent', 'max_discount', 'first_ride_only', 'is_active', 'expires_at']


@admin.register(WalletTransaction)
class WalletTransactionAdmin(admin.ModelAdmin):
    list_display = ['user', 'kind', 'amount', 'description', 'created_at']
    list_filter = ['kind']


admin.site.register(Profile)
admin.site.register(SOSAlert)
