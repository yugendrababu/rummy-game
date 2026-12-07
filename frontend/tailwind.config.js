const path = require("path");

module.exports = {
  content: [
    path.join(__dirname, "index.html"),
    path.join(__dirname, "src/**/*.{js,jsx}")
  ],
  theme: {
    extend: {
      colors: {
        table: "#0f7a4a",
        felt: "#095d39",
        gold: "#f7c948",
        ink: "#17202a"
      }
    }
  },
  plugins: []
};
