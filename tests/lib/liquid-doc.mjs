export function registerLiquidDocSkip(engine) {
  engine.registerTag("doc", {
    parse(_token, remainTokens) {
      let token;
      while ((token = remainTokens.shift())) {
        if (token.name === "enddoc") return;
      }
      throw new Error("{% doc %} not closed");
    },
    render() {
      return "";
    },
  });
}
