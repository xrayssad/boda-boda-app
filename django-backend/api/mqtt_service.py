"""MQTT carries signals, not data.

A message only says "something changed"; clients then re-read the REST API with
their own token. That keeps phone numbers and locations off the broker, and a
lost message costs a few seconds of delay instead of a wrong screen.
"""
import json
import logging
import os
import threading

import paho.mqtt.client as mqtt

logger = logging.getLogger(__name__)

REQUESTS_TOPIC = 'twendego/ride/request'


class MQTTService:
    def __init__(self):
        self.client = None
        self._lock = threading.Lock()

    def _get_client(self):
        with self._lock:
            if self.client is None:
                client = mqtt.Client()
                client.reconnect_delay_set(1, 30)
                # connect_async + loop_start: the web request never waits for the broker.
                client.connect_async(os.environ.get('MQTT_BROKER', 'mosquitto'),
                                     int(os.environ.get('MQTT_PORT', '1883')), 60)
                client.loop_start()
                self.client = client
            return self.client

    def publish(self, topic, payload):
        if os.environ.get('MQTT_DISABLED'):
            return
        try:
            self._get_client().publish(topic, json.dumps(payload), qos=0)
        except Exception as error:  # realtime is best effort; REST polling covers it
            logger.warning('MQTT publish to %s failed: %s', topic, error)

    def ride_changed(self, ride, event):
        self.publish(f'twendego/ride/{ride.share_token}', {'event': event})

    def requests_changed(self):
        self.publish(REQUESTS_TOPIC, {'event': 'requests_changed'})


mqtt_service = MQTTService()
