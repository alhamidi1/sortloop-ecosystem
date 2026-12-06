import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../config/app_config.dart';
import '../models/intake_models.dart';
import '../services/onnx_classifier_service.dart';
import '../services/supabase_service.dart';

class CollectorHomeScreen extends StatefulWidget {
  const CollectorHomeScreen({
    super.key,
    required this.supabase,
    required this.classifier,
  });

  final SupabaseService supabase;
  final OnnxClassifierService classifier;

  @override
  State<CollectorHomeScreen> createState() => _CollectorHomeScreenState();
}

class _CollectorHomeScreenState extends State<CollectorHomeScreen> {
  static const MethodChannel _mediaChannel = MethodChannel('sortloop/media');

  int _tabIndex = 0;

  // Stations & History
  List<MrfStation> _stations = [];
  String? _selectedStationId;
  List<IntakeLogItem> _history = [];
  bool _loadingRemote = false;

  // Current item state
  Uint8List? _imageBytes;
  String _imageName = 'cardboard.jpg';
  ClassificationResult? _classification;
  AiAdvisorResult? _advice;
  final _weightController = TextEditingController(text: '1.0');

  bool _classifying = false;
  bool _advising = false;
  bool _submitting = false;
  String? _bannerMessage;
  bool _bannerIsError = false;

  @override
  void initState() {
    super.initState();
    _loadSample('cardboard');
    _refreshRemoteData();
  }

  @override
  void dispose() {
    _weightController.dispose();
    super.dispose();
  }

  void _showBanner(String message, {bool isError = false}) {
    if (!mounted) return;
    setState(() {
      _bannerMessage = message;
      _bannerIsError = isError;
    });
  }

  Future<void> _refreshRemoteData() async {
    setState(() => _loadingRemote = true);
    try {
      final results = await Future.wait([
        widget.supabase.fetchStations(),
        widget.supabase.fetchIntakeLogs(),
      ]);
      if (!mounted) return;
      final stations = results[0] as List<MrfStation>;
      final logs = results[1] as List<IntakeLogItem>;
      setState(() {
        _stations = stations;
        if (_selectedStationId == null && stations.isNotEmpty) {
          _selectedStationId = stations.first.id;
        }
        _history = logs;
      });
    } catch (e) {
      _showBanner(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _loadingRemote = false);
    }
  }

  Future<void> _loadSample(String material) async {
    try {
      final data = await rootBundle.load('assets/samples/$material.jpg');
      if (!mounted) return;
      setState(() {
        _imageBytes = data.buffer.asUint8List();
        _imageName = '$material.jpg';
        _classification = null;
        _advice = null;
        _bannerMessage = null;
      });
    } catch (e) {
      _showBanner('Failed to load bundled sample: $e', isError: true);
    }
  }

  Future<void> _pickMedia(String method) async {
    try {
      final bytes = await _mediaChannel.invokeMethod<Uint8List>(method);
      if (bytes == null || bytes.isEmpty) return;
      if (!mounted) return;
      setState(() {
        _imageBytes = bytes;
        _imageName = method == 'captureFromCamera'
            ? 'camera_${DateTime.now().millisecondsSinceEpoch}.jpg'
            : 'gallery_${DateTime.now().millisecondsSinceEpoch}.jpg';
        _classification = null;
        _advice = null;
        _bannerMessage = null;
      });
    } catch (e) {
      _showBanner('Media capture unavailable: $e', isError: true);
    }
  }

  Future<void> _runInference() async {
    final bytes = _imageBytes;
    if (bytes == null) return;
    setState(() {
      _classifying = true;
      _bannerMessage = null;
    });
    try {
      final result = await widget.classifier.classifyBytes(bytes);
      if (!mounted) return;
      setState(() => _classification = result);
    } catch (e) {
      _showBanner('ONNX inference failed: $e', isError: true);
    } finally {
      if (mounted) setState(() => _classifying = false);
    }
  }

  Future<void> _fetchAdvice() async {
    final cls = _classification;
    if (cls == null) return;
    setState(() {
      _advising = true;
      _bannerMessage = null;
    });
    try {
      final weight = double.tryParse(_weightController.text.trim()) ?? 1.0;
      final stationName = _stations
              .where((s) => s.id == _selectedStationId)
              .map((s) => s.name)
              .firstOrNull ??
          'SortLoop MRF';

      final advice = await widget.supabase.fetchAiAdvisor(
        materialClass: cls.topClass,
        confidence: cls.confidence,
        weightKg: weight,
        stationName: stationName,
      );
      if (!mounted) return;
      setState(() => _advice = advice);
    } catch (e) {
      _showBanner(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _advising = false);
    }
  }

  Future<void> _submitIntake() async {
    final bytes = _imageBytes;
    final cls = _classification;
    final stationId = _selectedStationId;
    if (bytes == null || cls == null || stationId == null) {
      _showBanner(
        'Classify a photo and choose an MRF station first.',
        isError: true,
      );
      return;
    }

    final weight = double.tryParse(_weightController.text.trim());
    if (weight == null || weight <= 0) {
      _showBanner('Enter a valid positive weight in kg.', isError: true);
      return;
    }

    setState(() {
      _submitting = true;
      _bannerMessage = null;
    });

    try {
      final imageUrl =
          await widget.supabase.uploadWasteImage(bytes, _imageName);

      var adviceSummary = _advice?.summary;
      if (adviceSummary == null && _advice != null && _advice!.preparationSteps.isNotEmpty) {
        adviceSummary = _advice!.preparationSteps.take(2).join(' ');
      }

      final probs = <String, double>{
        for (final s in cls.scores) s.label: double.parse(s.probability.toStringAsFixed(6)),
      };

      final inserted = await widget.supabase.submitIntakeLog(
        imageUrl: imageUrl,
        predictedClass: cls.topClass,
        confidence: cls.confidence,
        weightKg: weight,
        stationId: stationId,
        classProbabilities: probs,
        aiAdviceSummary: adviceSummary,
      );

      if (!mounted) return;
      setState(() {
        _history = [inserted, ..._history];
        _tabIndex = 1;
      });
      _showBanner(
        'Synced ${cls.topClass} (${(cls.confidence * 100).round()}%) to MRF queue!',
      );
    } catch (e) {
      _showBanner(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final email = widget.supabase.currentSession?.email ?? 'Collector';

    return Scaffold(
      backgroundColor: const Color(0xFFF3F6F3),
      appBar: AppBar(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'SortLoop Collector',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 18,
                color: Color(0xFF20372F),
              ),
            ),
            Text(
              email,
              style: const TextStyle(fontSize: 12, color: Color(0xFF586B63)),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh Supabase data',
            onPressed: _loadingRemote ? null : _refreshRemoteData,
            icon: const Icon(Icons.refresh, color: Color(0xFF174F46)),
          ),
          IconButton(
            tooltip: 'Sign out',
            onPressed: widget.supabase.signOut,
            icon: const Icon(Icons.logout, color: Color(0xFF20372F)),
          ),
        ],
      ),
      body: Column(
        children: [
          if (_bannerMessage != null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              color: _bannerIsError
                  ? const Color(0xFFFEF2F2)
                  : const Color(0xFFE6EFEA),
              child: Text(
                _bannerMessage!,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: _bannerIsError
                      ? const Color(0xFF991B1B)
                      : const Color(0xFF174F46),
                ),
              ),
            ),
          Expanded(
            child: _tabIndex == 0 ? _buildScannerTab() : _buildHistoryTab(),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        backgroundColor: Colors.white,
        indicatorColor: const Color(0xFFE6EFEA),
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.camera_alt_outlined),
            selectedIcon: Icon(Icons.camera_alt, color: Color(0xFF174F46)),
            label: 'Intake Scan',
          ),
          NavigationDestination(
            icon: Badge(
              label: Text('${_history.length}'),
              child: const Icon(Icons.history),
            ),
            selectedIcon: const Icon(Icons.history, color: Color(0xFF174F46)),
            label: 'My Syncs',
          ),
        ],
      ),
    );
  }

  Widget _buildScannerTab() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Preview Card
        Card(
          elevation: 0,
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: const BorderSide(color: Color(0xFFD8E2DB)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      '1. Capture or Pick Waste Sample',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                        color: Color(0xFF20372F),
                      ),
                    ),
                    Text(
                      _imageName,
                      style: const TextStyle(
                        fontSize: 11,
                        color: Color(0xFF586B63),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Container(
                    height: 210,
                    color: const Color(0xFFF3F6F3),
                    child: _imageBytes != null
                        ? Image.memory(_imageBytes!, fit: BoxFit.contain)
                        : const Center(child: Text('No image selected')),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _pickMedia('captureFromCamera'),
                        icon: const Icon(Icons.photo_camera, size: 18),
                        label: const Text('Camera'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _pickMedia('pickFromGallery'),
                        icon: const Icon(Icons.photo_library, size: 18),
                        label: const Text('Gallery'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                const Text(
                  'Quick Test Samples (TrashNet):',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF586B63),
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  height: 38,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: AppConfig.materialClasses.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 8),
                    itemBuilder: (_, idx) {
                      final mat = AppConfig.materialClasses[idx];
                      final selected = _imageName == '$mat.jpg';
                      return ChoiceChip(
                        label: Text(mat),
                        selected: selected,
                        onSelected: (_) => _loadSample(mat),
                        selectedColor: const Color(0xFFE6EFEA),
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // On-device CNN inference card
        Card(
          elevation: 0,
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: const BorderSide(color: Color(0xFFD8E2DB)),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  '2. On-Device ONNX CNN Classification',
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 15,
                    color: Color(0xFF20372F),
                  ),
                ),
                const SizedBox(height: 10),
                FilledButton.icon(
                  onPressed: _classifying ? null : _runInference,
                  icon: const Icon(Icons.memory),
                  label: Text(
                    _classifying
                        ? 'Running On-Device CNN…'
                        : 'Classify Material (ONNX Runtime)',
                  ),
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF174F46),
                    padding: const EdgeInsets.symmetric(vertical: 13),
                  ),
                ),
                if (_classification != null) ...[
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF3F6F3),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'PREDICTED CLASS',
                              style: TextStyle(
                                fontSize: 11,
                                color: Color(0xFF586B63),
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              _classification!.topClass.toUpperCase(),
                              style: const TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF174F46),
                              ),
                            ),
                          ],
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              '${(_classification!.confidence * 100).toStringAsFixed(1)}%',
                              style: const TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF20372F),
                              ),
                            ),
                            Text(
                              '${_classification!.latencyMs} ms on-device',
                              style: const TextStyle(
                                fontSize: 11,
                                color: Color(0xFF586B63),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  ..._classification!.scores.map(
                    (s) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 3),
                      child: Row(
                        children: [
                          SizedBox(
                            width: 78,
                            child: Text(
                              s.label,
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                          Expanded(
                            child: LinearProgressIndicator(
                              value: s.probability,
                              minHeight: 7,
                              borderRadius: BorderRadius.circular(4),
                              backgroundColor: const Color(0xFFE6EFEA),
                              color: const Color(0xFF174F46),
                            ),
                          ),
                          SizedBox(
                            width: 48,
                            child: Text(
                              '${(s.probability * 100).toStringAsFixed(1)}%',
                              textAlign: TextAlign.end,
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // AI Advisor + Sync to Supabase Card
        if (_classification != null)
          Card(
            elevation: 0,
            color: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(18),
              side: const BorderSide(color: Color(0xFFD8E2DB)),
            ),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '3. AI Recycling Advice & MRF Sync',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                      color: Color(0xFF20372F),
                    ),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedStationId,
                    decoration: InputDecoration(
                      labelText: 'Target MRF Station',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      isDense: true,
                    ),
                    items: _stations
                        .map(
                          (s) => DropdownMenuItem(
                            value: s.id,
                            child: Text(s.name),
                          ),
                        )
                        .toList(),
                    onChanged: (v) => setState(() => _selectedStationId = v),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _weightController,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Weight (kg)',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed: _advising ? null : _fetchAdvice,
                    icon: const Icon(Icons.auto_awesome, size: 18),
                    label: Text(
                      _advising
                          ? 'Asking AI Advisor…'
                          : 'Get AI Recycling Preparation Advice',
                    ),
                  ),
                  if (_advice != null) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFE6EFEA),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Est. Recovery Value: ${_advice!.estimatedValueIdr}',
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF174F46),
                            ),
                          ),
                          if (_advice!.preparationSteps.isNotEmpty) ...[
                            const SizedBox(height: 6),
                            ..._advice!.preparationSteps.map(
                              (step) => Text('• $step',
                                  style: const TextStyle(fontSize: 12)),
                            ),
                          ],
                          if (_advice!.contaminationWarnings.isNotEmpty) ...[
                            const SizedBox(height: 6),
                            ..._advice!.contaminationWarnings.map(
                              (w) => Text(
                                '⚠ $w',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF92400E),
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: _submitting ? null : _submitIntake,
                    icon: const Icon(Icons.cloud_upload),
                    label: Text(
                      _submitting
                          ? 'Uploading & Syncing…'
                          : 'Upload Photo & Sync to Supabase',
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF174F46),
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildHistoryTab() {
    return RefreshIndicator(
      onRefresh: _refreshRemoteData,
      child: _history.isEmpty
          ? ListView(
              children: const [
                SizedBox(height: 100),
                Center(
                  child: Text(
                    'No intake logs synced yet.\nCapture and submit an item in Intake Scan.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Color(0xFF586B63)),
                  ),
                ),
              ],
            )
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: _history.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (_, idx) {
                final item = _history[idx];
                return Card(
                  elevation: 0,
                  color: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                    side: const BorderSide(color: Color(0xFFD8E2DB)),
                  ),
                  child: ListTile(
                    leading: item.imageUrl != null
                        ? ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: Image.network(
                              item.imageUrl!,
                              width: 52,
                              height: 52,
                              fit: BoxFit.cover,
                              errorBuilder: (_, _, _) =>
                                  const Icon(Icons.recycling),
                            ),
                          )
                        : const Icon(Icons.recycling, color: Color(0xFF174F46)),
                    title: Text(
                      '${item.effectiveClass.toUpperCase()} · ${(item.confidence * 100).round()}%',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      '${item.stationName ?? "MRF"} · ${item.weightKg?.toStringAsFixed(2) ?? "—"} kg · ${item.status}',
                    ),
                    trailing: Chip(
                      label: Text(
                        item.status,
                        style: const TextStyle(fontSize: 11),
                      ),
                    ),
                  ),
                );
              },
            ),
    );
  }
}
