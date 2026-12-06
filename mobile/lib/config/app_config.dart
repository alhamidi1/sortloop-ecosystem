class AppConfig {
  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'https://karpnwyajjlmkegtotdk.supabase.co',
  );

  // Public Supabase client anon key (safe for client distribution under RLS).
  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
    defaultValue:
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImthcnBud3lhampsbWtlZ3RvdGRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NzY5NzQsImV4cCI6MjExMjE1Mjk3NH0.0ReJZ7xki2lDURhMZzs1EeXZho0R3cj3y1i6zm_q8dc',
  );

  static const String demoEmail = String.fromEnvironment(
    'DEMO_EMAIL',
    defaultValue: 'reviewer@sortloop.app',
  );

  static const String demoPassword = String.fromEnvironment(
    'DEMO_PASSWORD',
    defaultValue: 'SortLoop@2026!',
  );

  static const String oauthRedirectUrl =
      'app.sortloop.sortloopmobile://login-callback/';

  static const String onnxModelAsset = 'assets/model/sortloop.onnx';
  static const int modelInputSize = 224;
  static const String modelName = 'mobilenet_v3_large_onnx';

  static const List<String> materialClasses = [
    'cardboard',
    'glass',
    'metal',
    'paper',
    'plastic',
    'trash',
  ];

  static const List<double> imagenetMean = [0.485, 0.456, 0.406];
  static const List<double> imagenetStd = [0.229, 0.224, 0.225];

  static bool get isConfigured =>
      supabaseUrl.isNotEmpty && supabaseAnonKey.isNotEmpty;
}
