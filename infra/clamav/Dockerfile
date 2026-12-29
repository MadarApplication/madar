# The malware scanner (D-22). Tested against our client in the `supabase` job of CI.
# On Cloudflare it becomes a container beside the API. It has never been deployed.
FROM clamav/clamav:1.5.5

# Without this, a PDF whose password nobody gave would pass as clean although nothing was read (D-28).
RUN echo "AlertEncryptedDoc yes" >> /etc/clamav/clamd.conf

EXPOSE 3310
