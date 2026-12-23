fn main() {
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        return vk_terminal::bridge();
    }
    vk_terminal::run()
}
