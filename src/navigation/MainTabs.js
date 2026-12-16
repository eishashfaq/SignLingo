import React from 'react';
import { View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';

import CustomTabBar from '../components/CustomTabBar';
import HomeScreen from '../screens/HomeScreen';
import TranslateScreen from '../screens/TranslateScreen';
import TextToSignScreen from '../screens/TextToSignScreen';
import SignDemonstrationScreen from '../screens/SignDemonstrationScreen';
import HistoryScreen from '../screens/HistoryScreen';
import FavoritesScreen from '../screens/FavoritesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import EditProfileScreen from '../screens/EditProfileScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { useAppTheme } from '../context/ThemeContext';

const Tab = createBottomTabNavigator();
const HistoryStack = createNativeStackNavigator();
const ProfileStack = createNativeStackNavigator();

function TranslateFlow({ route, navigation }) {
  const [currentScreen, setCurrentScreen] = React.useState('signToText');
  const [demoText, setDemoText] = React.useState('');
  const consumedTranslateRequestRef = React.useRef(null);
  const { colors } = useAppTheme();

  const handleBackToSignToText = () => setCurrentScreen('signToText');
  const handleShowSignDemo = (text) => {
    setDemoText(text);
    setCurrentScreen('signDemo');
  };

  React.useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      setCurrentScreen('signToText');
      setDemoText('');
    });
    return unsubscribe;
  }, [navigation]);

  useFocusEffect(
    React.useCallback(() => {
      const request = route?.params?.translateRequest;
      if (!request) return;
      const requestKey = `${request.mode || 'signToText'}:${request.timestamp || 0}`;
      if (consumedTranslateRequestRef.current === requestKey) return;
      consumedTranslateRequestRef.current = requestKey;
      const mode = request.mode === 'textToSign' ? 'textToSign' : 'signToText';
      setCurrentScreen(mode);
      setDemoText('');
    }, [route?.params?.translateRequest])
  );

  if (currentScreen === 'textToSign') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.ivory }}>
        <TextToSignScreen onBack={handleBackToSignToText} onShowSigns={handleShowSignDemo} />
      </View>
    );
  }

  if (currentScreen === 'signDemo') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.ivory }}>
        <SignDemonstrationScreen onBack={() => setCurrentScreen('textToSign')} initialSign={demoText} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <TranslateScreen onBack={() => navigation.navigate('Home')} />
    </View>
  );
}

function HistoryStackScreen() {
  return (
    <HistoryStack.Navigator screenOptions={{ headerShown: false }}>
      <HistoryStack.Screen name="HistoryMain" component={HistoryScreen} />
      <HistoryStack.Screen name="Favorites" component={FavoritesScreen} />
    </HistoryStack.Navigator>
  );
}

function ProfileStackScreen() {
  const { colors } = useAppTheme();

  return (
    <ProfileStack.Navigator
      screenOptions={{
        headerShown: false,
        // Consistent stack background prevents white flashes during transitions.
        contentStyle: { backgroundColor: colors.ivory },
      }}
    >
      <ProfileStack.Screen name="ProfileMain" component={ProfileScreen} />
      <ProfileStack.Screen
        name="EditProfile"
        component={EditProfileScreen}
        options={{ animation: 'none' }}
      />
      <ProfileStack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ animation: 'none' }}
      />
    </ProfileStack.Navigator>
  );
}

export default function MainTabs() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={(props) => <CustomTabBar {...props} />}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Translate" component={TranslateFlow} />
      <Tab.Screen name="History" component={HistoryStackScreen} />
      <Tab.Screen name="Profile" component={ProfileStackScreen} />
    </Tab.Navigator>
  );
}
