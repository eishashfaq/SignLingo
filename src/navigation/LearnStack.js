import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import LearnScreen from '../screens/LearnScreen';
import LearningLevelsScreen from '../screens/LearningLevelsScreen';
import LearningCategoriesScreen from '../screens/LearningCategoriesScreen';
import CategorySignsScreen from '../screens/CategorySignsScreen';
import SignDemonstrationScreen from '../screens/SignDemonstrationScreen';

const Stack = createNativeStackNavigator();

function DemoWrapper({ navigation, route }) {
  const sign = route?.params?.sign || 'hello';
  return (
    <SignDemonstrationScreen
      initialSign={sign}
      onBack={() => navigation.goBack()}
    />
  );
}

export default function LearnStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="LearnHome" component={LearnScreen} />
      <Stack.Screen name="LearningLevels" component={LearningLevelsScreen} />
      <Stack.Screen name="LearningCategories" component={LearningCategoriesScreen} />
      <Stack.Screen name="CategorySigns" component={CategorySignsScreen} />
      <Stack.Screen name="SignDemonstration" component={DemoWrapper} />
    </Stack.Navigator>
  );
}
