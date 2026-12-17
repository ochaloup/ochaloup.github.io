const path = require('path')

module.exports = {
  devtool: 'source-map',
  optimization: {
    // keeps the readable Solana Kit error messages, which production builds reduce to codes
    nodeEnv: 'development',
  },
  entry: './src/script.ts',
  output: {
    filename: 'bundle.js',
    path: path.resolve(__dirname, 'dist'),
  },
  devServer: {
    static: path.join(__dirname),
    compress: true,
    port: 4000,
    devMiddleware: { writeToDisk: true },
  },
  resolve: {
    extensions: ['.ts', '.js', '.tsx'],
    fallback: {
      crypto: false,
    },
  },
  module: {
    rules: [
      {
        test: /script\.ts$/,
        loader: 'expose-loader',
        options: {
          exposes: ['scriptNamespace'],
        },
        exclude: /node_modules/,
      },
      {
        test: /\.ts$/,
        loader: 'ts-loader',
        exclude: /node_modules/,
      },
    ],
  },
}
