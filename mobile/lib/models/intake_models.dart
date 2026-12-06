class ClassScore {
  const ClassScore({required this.label, required this.probability});

  final String label;
  final double probability;
}

class ClassificationResult {
  const ClassificationResult({
    required this.topClass,
    required this.confidence,
    required this.scores,
    required this.latencyMs,
  });

  final String topClass;
  final double confidence;
  final List<ClassScore> scores;
  final int latencyMs;
}

class MrfStation {
  const MrfStation({
    required this.id,
    required this.name,
    required this.location,
  });

  final String id;
  final String name;
  final String location;

  factory MrfStation.fromJson(Map<String, dynamic> json) {
    return MrfStation(
      id: json['id'].toString(),
      name: (json['name'] ?? 'Unknown Station').toString(),
      location: (json['district'] ?? json['address'] ?? '').toString(),
    );
  }
}

class AiAdvisorResult {
  const AiAdvisorResult({
    required this.materialClass,
    required this.preparationSteps,
    required this.contaminationWarnings,
    required this.estimatedValueIdr,
    this.summary,
  });

  final String materialClass;
  final List<String> preparationSteps;
  final List<String> contaminationWarnings;
  final String estimatedValueIdr;
  final String? summary;

  factory AiAdvisorResult.fromJson(
    Map<String, dynamic> json,
    String fallbackClass,
  ) {
    final stepsRaw = json['preparation_steps'] ?? json['steps'] ?? [];
    final warningsRaw = json['contamination_warnings'] ?? json['warnings'] ?? [];
    final valueRaw = json['estimated_recovery_value_idr'] ??
        json['estimated_value_idr'] ??
        json['recovery_value'] ??
        'N/A';

    String formattedValue;
    if (valueRaw is Map) {
      final batch = valueRaw['estimated_batch_idr'];
      final grade = valueRaw['market_grade'];
      final minKg = valueRaw['min_idr_per_kg'];
      final maxKg = valueRaw['max_idr_per_kg'];
      if (batch != null) {
        formattedValue =
            'IDR $batch${grade != null ? ' ($grade)' : ''}';
      } else if (minKg != null && maxKg != null) {
        formattedValue = 'IDR $minKg–$maxKg/kg';
      } else {
        formattedValue = valueRaw['note']?.toString() ?? 'See MRF pricing';
      }
    } else if (valueRaw is num) {
      formattedValue = 'IDR ${valueRaw.toStringAsFixed(0)}';
    } else {
      formattedValue = valueRaw.toString();
    }

    return AiAdvisorResult(
      materialClass: (json['material_class'] ?? fallbackClass).toString(),
      preparationSteps: stepsRaw is List
          ? stepsRaw.map((e) => e.toString()).toList()
          : <String>[],
      contaminationWarnings: warningsRaw is List
          ? warningsRaw.map((e) => e.toString()).toList()
          : <String>[],
      estimatedValueIdr: formattedValue,
      summary: json['summary']?.toString() ??
          json['recyclability_notes']?.toString(),
    );
  }
}

class IntakeLogItem {
  const IntakeLogItem({
    required this.id,
    required this.predictedClass,
    required this.confidence,
    required this.status,
    required this.createdAt,
    this.imageUrl,
    this.operatorOverrideClass,
    this.weightKg,
    this.stationName,
    this.aiAdviceSummary,
  });

  final String id;
  final String predictedClass;
  final double confidence;
  final String status;
  final DateTime createdAt;
  final String? imageUrl;
  final String? operatorOverrideClass;
  final double? weightKg;
  final String? stationName;
  final String? aiAdviceSummary;

  String get effectiveClass =>
      (operatorOverrideClass != null && operatorOverrideClass!.isNotEmpty)
          ? operatorOverrideClass!
          : predictedClass;

  factory IntakeLogItem.fromJson(Map<String, dynamic> json) {
    final station = json['stations'];
    return IntakeLogItem(
      id: json['id'].toString(),
      predictedClass: (json['predicted_class'] ?? 'unknown').toString(),
      confidence: (json['confidence'] is num)
          ? (json['confidence'] as num).toDouble()
          : 0.0,
      status: (json['status'] ?? 'pending').toString(),
      createdAt: DateTime.tryParse((json['created_at'] ?? '').toString()) ??
          DateTime.now(),
      imageUrl: json['image_url']?.toString(),
      operatorOverrideClass: json['operator_override_class']?.toString(),
      weightKg: (json['weight_kg'] is num)
          ? (json['weight_kg'] as num).toDouble()
          : null,
      stationName:
          station is Map ? station['name']?.toString() : null,
      aiAdviceSummary: json['ai_advice_summary']?.toString(),
    );
  }
}
