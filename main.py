import json
import os
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from typing import List

app = FastAPI()

# Cấp phép cho file HTML (chạy ở localhost) được gọi API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_FILE = "database.json"

# Dữ liệu mặc định nếu chưa có file DB
DEFAULT_STATE = {
    "clubs": [],
    "ties": [],
    "customGroups": ['Bảng A', 'Bảng B']
}

def load_db():
    if os.path.exists(DB_FILE):
        try:
            with open(DB_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except:
            pass
    return DEFAULT_STATE

def save_db(state):
    with open(DB_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)

# Quản lý các kết nối Realtime (WebSockets)
class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        self.active_connections.remove(websocket)

    async def broadcast(self, message: str, exclude: WebSocket = None):
        for connection in self.active_connections:
            if connection != exclude:
                try:
                    await connection.send_text(message)
                except:
                    pass

manager = ConnectionManager()
app_state = load_db()

@app.get("/api/state")
async def get_state():
    """Lấy dữ liệu giải đấu khi mới mở trang web"""
    return app_state

@app.post("/api/state")
async def update_state(new_state: dict):
    """Nhận dữ liệu mới từ HTML (khi có người nhập tỷ số, thêm đội...)"""
    global app_state
    app_state.update(new_state)
    save_db(app_state)
    
    # Báo cho tất cả các thiết bị khác cập nhật màn hình
    await manager.broadcast(json.dumps(app_state))
    return {"status": "success"}

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """Đường ống WebSockets duy trì kết nối 2 chiều"""
    await manager.connect(websocket)
    try:
        while True:
            # Lắng nghe nếu client gửi dữ liệu trực tiếp qua WS
            data = await websocket.receive_text()
            global app_state
            app_state = json.loads(data)
            save_db(app_state)
            await manager.broadcast(data, exclude=websocket)
    except WebSocketDisconnect:
        manager.disconnect(websocket)

if __name__ == "__main__":
    import uvicorn
    # Chạy server ở cổng 8000
    uvicorn.run(app, host="0.0.0.0", port=8000)