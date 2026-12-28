from rest_framework.views import exception_handler


class RideError(Exception):
    """A business rule was broken. Shown to the user as is."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _first_message(data):
    if isinstance(data, dict):
        for key, value in data.items():
            message = _first_message(value)
            return message if key in ('detail', 'non_field_errors') else f'{key}: {message}'
    if isinstance(data, list) and data:
        return _first_message(data[0])
    return str(data)


def api_exception_handler(exc, context):
    """Every error leaves the API as {success: false, error: "..."}."""
    from rest_framework.response import Response
    if isinstance(exc, RideError):
        return Response({'success': False, 'error': exc.message}, status=exc.status)
    response = exception_handler(exc, context)
    if response is not None:
        response.data = {'success': False, 'error': _first_message(response.data)}
    return response
