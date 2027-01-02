from django.urls import path

from . import views

urlpatterns = [
    path('health/', views.health),

    path('auth/register/', views.register),
    path('auth/login/', views.login),
    path('auth/demo/', views.demo_login),
    path('auth/logout/', views.logout),
    path('me/', views.me),
    path('places/', views.places),
    path('places/<int:place_id>/', views.place_detail),

    path('search-locations/', views.search_locations),
    path('reverse-location/', views.reverse_location),
    path('nearby-drivers/', views.nearby_drivers),
    path('estimate/', views.estimate),
    path('directions/', views.directions),

    path('request-ride/', views.request_ride),
    path('promo/', views.check_promo),
    path('rides/', views.my_rides),
    path('rides/active/', views.active_ride),
    path('rides/<int:ride_id>/', views.ride_detail),
    path('rides/<int:ride_id>/accept/', views.accept_ride),
    path('rides/<int:ride_id>/decline/', views.decline_ride),
    path('rides/<int:ride_id>/arrive/', views.arrive_ride),
    path('rides/<int:ride_id>/start/', views.start_ride),
    path('rides/<int:ride_id>/complete/', views.complete_ride),
    path('rides/<int:ride_id>/cancel/', views.cancel_ride),
    path('rides/<int:ride_id>/rate/', views.rate_ride),
    path('rides/<int:ride_id>/messages/', views.messages),
    path('rides/<int:ride_id>/sos/', views.sos),
    path('track/<uuid:token>/', views.track),

    path('driver/online/', views.driver_online),
    path('driver/location/', views.driver_location),
    path('driver/offers/', views.driver_offers),
    path('driver/earnings/', views.driver_earnings),

    path('wallet/', views.wallet),
    path('wallet/top-up/', views.top_up),

    path('telemetry/', views.telemetry),

    path('ops/overview/', views.ops_overview),
    path('ops/drivers/<int:driver_id>/verify/', views.ops_verify_driver),
    path('ops/drivers/<int:driver_id>/battery/', views.ops_battery),
    path('ops/drivers/<int:driver_id>/device-key/', views.ops_device_key),
    path('ops/energy/', views.ops_energy),
    path('ops/rides/<int:ride_id>/trail/', views.ops_trail),
    path('ops/alerts/<int:alert_id>/resolve/', views.ops_resolve_alert),
]
