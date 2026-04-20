#!/bin/bash
# Start Medplum dev servers (Admin + Provider)
# Usage: bash start-dev.sh

LOG_DIR="d:/medplum-main/logs"
mkdir -p "$LOG_DIR"

echo "=== Starting Medplum Dev Servers ==="

# Kill existing processes on ports 3001, 3002
for PORT in 3001 3002; do
  PID=$(netstat -ano 2>/dev/null | grep ":${PORT}.*LISTENING" | awk '{print $5}' | head -1)
  if [ -n "$PID" ] && [ "$PID" != "0" ]; then
    echo "Killing existing process on port $PORT (PID: $PID)"
    taskkill //F //PID "$PID" > /dev/null 2>&1
  fi
done

sleep 1

# Start Admin App (port 3001)
echo "Starting Admin App on port 3001..."
cd d:/medplum-main/packages/app
nohup npx vite --port 3001 > "$LOG_DIR/admin.log" 2>&1 &
ADMIN_PID=$!
echo "Admin App PID: $ADMIN_PID"

# Start Provider App (port 3002)
echo "Starting Provider App on port 3002..."
cd d:/medplum-main/examples/medplum-provider
nohup npx vite --port 3002 > "$LOG_DIR/provider.log" 2>&1 &
PROVIDER_PID=$!
echo "Provider App PID: $PROVIDER_PID"

# Wait and verify
sleep 5

ADMIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3001 2>/dev/null)
PROVIDER_STATUS=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3002 2>/dev/null)

echo ""
echo "=== Status ==="
echo "Admin App   (3001): $ADMIN_STATUS"
echo "Provider App(3002): $PROVIDER_STATUS"
echo ""
echo "Logs: $LOG_DIR/admin.log, $LOG_DIR/provider.log"
echo "To stop: taskkill //F //PID $ADMIN_PID && taskkill //F //PID $PROVIDER_PID"
