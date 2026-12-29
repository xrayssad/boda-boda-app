from django.contrib import admin
from django.urls import path, include

from api.metrics import metrics

urlpatterns = [
    path('metrics', metrics),
    path('admin/', admin.site.urls),
    path('api/', include('api.urls')),
]
