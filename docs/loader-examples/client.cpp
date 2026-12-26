// Mizak Service — Exemple client Loader en C++ (libcurl)
// Compilation (Linux/macOS): g++ -std=c++17 client.cpp -lcurl -o mizak_loader_example
// Compilation (Windows): vcpkg install curl, puis lier libcurl.

#include <curl/curl.h>
#include <iostream>
#include <string>

static size_t WriteCallback(void* contents, size_t size, size_t nmemb, void* userp) {
    size_t total = size * nmemb;
    static_cast<std::string*>(userp)->append(static_cast<char*>(contents), total);
    return total;
}

std::string PostJson(const std::string& url, const std::string& json) {
    CURL* curl = curl_easy_init();
    std::string response;
    if (!curl) return response;

    struct curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, "Content-Type: application/json");

    curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_POSTFIELDS, json.c_str());
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, WriteCallback);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response);
    curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 1L);

    curl_easy_perform(curl);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return response;
}

int main() {
    const std::string base = "https://MON-DOMAINE";
    const std::string loginJson =
        R"({"username":"demo","password":"password123","hwid":"HWID-EXAMPLE-1234"})";

    std::cout << "Login: " << PostJson(base + "/api/loader/login", loginJson) << "\n";
    return 0;
}
