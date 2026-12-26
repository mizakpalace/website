import hashlib
import uuid
import requests

BASE_URL = "https://MON-DOMAINE"

def get_hwid() -> str:
    return hashlib.sha256(str(uuid.getnode()).encode()).hexdigest()

class MizakLoaderClient:
    def __init__(self, base_url: str, username: str, password: str, hwid: str | None = None):
        self.base_url = base_url.rstrip("/")
        self.username = username
        self.password = password
        self.hwid = hwid or get_hwid()

    def _auth_body(self, extra: dict | None = None) -> dict:
        body = {"username": self.username, "password": self.password, "hwid": self.hwid}
        if extra:
            body.update(extra)
        return body

    def _auth_headers(self) -> dict:
        return {"x-username": self.username, "x-password": self.password, "x-hwid": self.hwid}

    def login(self) -> dict:
        r = requests.post(f"{self.base_url}/api/loader/login", json=self._auth_body(), timeout=15)
        r.raise_for_status()
        return r.json()

    def list_products(self) -> dict:
        r = requests.get(f"{self.base_url}/api/loader/products", headers=self._auth_headers(), timeout=15)
        r.raise_for_status()
        return r.json()

    def activate_key(self, key: str) -> dict:
        r = requests.post(f"{self.base_url}/api/loader/activate", json=self._auth_body({"key": key}), timeout=15)
        r.raise_for_status()
        return r.json()

    def check_license(self, product_id: int) -> dict:
        r = requests.post(f"{self.base_url}/api/loader/check-license", json=self._auth_body({"product_id": product_id}), timeout=15)
        r.raise_for_status()
        return r.json()

    def check_update(self, product_id: int) -> dict:
        r = requests.get(f"{self.base_url}/api/loader/check-update", params={"product_id": product_id}, timeout=15)
        r.raise_for_status()
        return r.json()

    def download_zip(self, product_id: int, filename: str, out_path: str) -> None:
        tok_res = requests.post(
            f"{self.base_url}/api/loader/request-token",
            json=self._auth_body({"product_id": product_id, "filename": filename}),
            timeout=15,
        )
        tok_res.raise_for_status()
        token = tok_res.json()["token"]
        dl = requests.get(
            f"{self.base_url}/{filename}",
            headers={"Authorization": f"Bearer {token}", "x-hwid": self.hwid},
            stream=True,
            timeout=60,
        )
        dl.raise_for_status()
        with open(out_path, "wb") as f:
            for chunk in dl.iter_content(chunk_size=65536):
                f.write(chunk)

if __name__ == "__main__":
    client = MizakLoaderClient(BASE_URL, "username", "password")
    print(client.login())
    print(client.list_products())
