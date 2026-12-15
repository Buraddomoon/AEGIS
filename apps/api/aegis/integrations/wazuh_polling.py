"""Compatibility import for the Wazuh ingestion poller."""

from aegis.integrations.ingestion_polling import IngestionPollingProvider as WazuhPollingProvider

__all__ = ["WazuhPollingProvider"]
