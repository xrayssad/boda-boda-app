"""The first operations login, from ADMIN_USERNAME and ADMIN_PASSWORD. Safe to run on every release."""
import os

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = __doc__

    def handle(self, *args, **options):
        User = get_user_model()
        username, password = os.environ.get('ADMIN_USERNAME', '').strip(), os.environ.get('ADMIN_PASSWORD', '')
        if not (username and password):
            self.stdout.write('ADMIN_USERNAME and ADMIN_PASSWORD are not set. No admin created.')
            return
        if User.objects.filter(username=username).exists():
            self.stdout.write('That username already exists. Nothing changed.')
            return
        try:
            validate_password(password, User(username=username))
        except ValidationError as error:
            raise CommandError(' '.join(error.messages))
        User.objects.create_user(username, password=password, is_staff=True)
        self.stdout.write('Admin created.')
