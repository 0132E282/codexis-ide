macro_rules! chat_prompt {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../.agents/prompts/chat/",
            $name
        ))
    };
}
